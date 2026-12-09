var n = 0;
addEventListener('message', function (e) {
  var d = e.data;
  if (e.source !== parent || !d || typeof d.path !== 'string') return;
  if (!/^(search(\/artist)?|track\/[0-9]+|artist\/[0-9]+(\/(top|albums))?)\?[\w%.~!*'()&=+-]*$/.test(d.path)) return;
  var cb = 'dz' + ++n;
  var s = document.createElement('script');
  var t = setTimeout(function () { done(null); }, 15000);
  function done(r) {
    clearTimeout(t);
    window[cb] = function () {};
    s.remove();
    parent.postMessage({ id: d.id, data: r }, '*');
  }
  window[cb] = done;
  s.onerror = function () { done(null); };
  s.src = 'https://api.deezer.com/' + d.path + '&output=jsonp&callback=' + cb;
  document.head.appendChild(s);
});
parent.postMessage({ ready: true }, '*');
