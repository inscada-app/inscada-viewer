const http = require('http');
const https = require('https');

// 502 and above come from something in front of the server (reverse proxy, CDN)
// saying the server itself is not available: 502/503/504, Cloudflare's 52x. 500 and
// 501 are the server's own answers, so it is up.
const FIRST_UNAVAILABLE_STATUS = 502;

function isAvailableStatus(statusCode) {
  return statusCode < FIRST_UNAVAILABLE_STATUS;
}

class ConnectionChecker {
  constructor(url, opts = {}) {
    this.url = url;
    this.interval = opts.interval || 3000;
    this.timeout = opts.timeout || 5000;
    // A reachable server is declared lost only after this many probes in a row
    // fail, so one dropped request does not take the page away from the user.
    this.failureThreshold = opts.failureThreshold || 3;
    this.online = false;
    this.timer = null;
    this.onStatusChange = opts.onStatusChange || (() => {});
    this._failures = 0;
    this._probe = null;
    this._generation = 0;
  }

  // Points the checker at another server. Nothing is known about it yet, so it
  // counts as offline (without a status-change call) until the next probe.
  setUrl(url) {
    if (url === this.url) return;
    this.url = url;
    this.online = false;
    this._failures = 0;
    // A probe still in flight is for the old address; its result is discarded.
    this._probe = null;
    this._generation += 1;
  }

  // Probes once and resolves to whether the server counts as online. Calls made
  // while a probe is in flight share it instead of starting another.
  check() {
    if (!this._probe) {
      const generation = this._generation;
      this._probe = this._ping().then((reachable) => {
        if (generation !== this._generation) return this.check();
        this._probe = null;
        this._record(reachable);
        return this.online;
      });
    }
    return this._probe;
  }

  _record(reachable) {
    if (reachable) {
      this._failures = 0;
      if (!this.online) {
        this.online = true;
        this.onStatusChange(true);
      }
      return;
    }
    if (!this.online) return;
    this._failures += 1;
    if (this._failures >= this.failureThreshold) {
      this._failures = 0;
      this.online = false;
      this.onStatusChange(false);
    }
  }

  // Starts the periodic probes. The first one is the caller's own check().
  start() {
    this.stop();
    this.timer = setInterval(() => this.check(), this.interval);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  _ping() {
    return new Promise((resolve) => {
      try {
        const parsedUrl = new URL(this.url);
        if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
          resolve(false);
          return;
        }
        const client = parsedUrl.protocol === 'https:' ? https : http;
        const req = client.request(
          {
            hostname: parsedUrl.hostname,
            port: parsedUrl.port,
            path: parsedUrl.pathname,
            method: 'HEAD',
            timeout: this.timeout,
            // This is only a reachability probe, not a security decision — the real
            // certificate trust decision is made by the TOFU flow in main.js's
            // 'certificate-error' handler before any page content is ever loaded.
            rejectUnauthorized: false,
          },
          (res) => {
            res.resume();
            resolve(isAvailableStatus(res.statusCode));
          }
        );
        req.on('error', () => resolve(false));
        req.on('timeout', () => {
          req.destroy();
          resolve(false);
        });
        req.end();
      } catch {
        resolve(false);
      }
    });
  }
}

module.exports = ConnectionChecker;
module.exports.isAvailableStatus = isAvailableStatus;
