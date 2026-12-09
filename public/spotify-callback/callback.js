// Spotify's sign-in sends the listener here (?code=… or ?error=…). Hand the result to the app
// (src/lib/spotifyPlayback.ts finishes the sign-in) and go back to the page they started from.
;(function () {
  var q = new URLSearchParams(location.search)
  localStorage.setItem('spotifree-spotify-return', JSON.stringify({ code: q.get('code'), state: q.get('state'), error: q.get('error') }))
  var back = '/'
  try {
    var pkce = JSON.parse(localStorage.getItem('spotifree-spotify-pkce') || 'null')
    if (pkce && typeof pkce.back === 'string' && pkce.back.charAt(0) === '/' && pkce.back.charAt(1) !== '/') back = pkce.back
  } catch (e) {}
  // The app lives one folder up from this page.
  var root = new URL('../', location.href).pathname
  if (back.indexOf(root) !== 0) back = root
  location.replace(back)
})()
