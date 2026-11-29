/* ScaleMyLife floating timer ticker (pipworker.js).

   The floating timer (app.js, "floating timer") paints the time left onto a
   canvas several times a second. While you work in another window the
   page is in the background, and browsers slow a background page's own timers
   to once a second or even once a minute, which would freeze the floating
   clock. A worker's timers keep their pace, so this file only sends a tick
   ten times a second and app.js paints on each one.

   It lives in its own file because the page's security policy (index.html)
   only allows scripts from this site, not workers built on the fly. */
setInterval(function () { postMessage(0); }, 100);
