// Decides what happens to a window a page asks for (window.open, target="_blank").
// Kept free of Electron so the rules can be unit-tested.

// The only kinds of address that are ever handed to the operating system. Anything
// else a page asks for (file:, custom protocol handlers, ...) is dropped: the page
// content is not ours, and "open with whatever is registered for this" is not a
// decision it gets to make.
const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

// Kinds of address that can belong to the server the opener is showing.
const SERVER_PROTOCOLS = new Set(['http:', 'https:', 'blob:']);

//   'internal' - a window of the Viewer: same session, and the opener keeps its handle
//   'external' - the default browser / mail program
//   'deny'     - nothing
function classify(targetUrl, openerUrl) {
  // A blank window is one the opener fills in afterwards (e.g. a report PDF).
  if (targetUrl === '' || targetUrl === 'about:blank') return 'internal';

  let target;
  try {
    target = new URL(targetUrl);
  } catch {
    return 'deny';
  }

  let openerOrigin = null;
  try {
    openerOrigin = new URL(openerUrl).origin;
  } catch {
    // No usable opener address: nothing counts as "the same server"
  }

  // The server's own pages stay inside the Viewer, where the user is signed in.
  // A blob: address reports the origin of the page that created it; pages without
  // a real origin (local files) report the string "null".
  const sameServer = openerOrigin !== null && openerOrigin !== 'null' && target.origin === openerOrigin;
  if (sameServer && SERVER_PROTOCOLS.has(target.protocol)) return 'internal';

  if (EXTERNAL_PROTOCOLS.has(target.protocol)) return 'external';
  return 'deny';
}

module.exports = { classify };
