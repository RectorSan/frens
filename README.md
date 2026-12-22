# Frens

A static site for making "friends trend" slides with 1 to 5 friends. Slides are 1080 wide and grow with the group, from 1350 to 1920 high (TikTok's full screen). There is no build step and no server code: host the folder as it is.

- `js/slide.js` draws a slide on a canvas. The preview and the exported PNGs both use it.
- `js/store.js` keeps work in the visitor's IndexedDB.
- `js/app.js` is the interface.
- `js/questions.js` is the list of ready-made questions, including the ones where friends vote for each other.
- `js/theme.js` applies a saved light or dark theme before the page draws.
- `js/faces.js` finds the face in a photo, on the visitor's device, so framing keeps it in.
- `js/search.js` searches Wikipedia and Wikimedia Commons for free-to-reuse pictures. Only the search words are sent.
- The Content-Security-Policy in `index.html` lets the page contact those two sites and nothing else.

To run it locally, serve the folder over http (opening `index.html` as a file won't work):

    npx http-server . -p 5180 -c-1

Bundled in `vendor/`, with licences beside them: fflate (MIT) and pico.js with its face data (MIT). Text uses each device's own font.
