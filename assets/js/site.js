// Remove any service worker the site's earlier theme left in this browser, so pages always come from the server.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then(function (registrations) {
    registrations.forEach(function (registration) { registration.unregister(); });
  });
}

// Small enhancements on documentation pages: heading anchors, "On this page", copy buttons on code.
(function () {
  var content = document.querySelector('.doc-content');
  if (!content) return;

  var toc = document.getElementById('toc');
  var headings = content.querySelectorAll('h2[id], h3[id]');
  headings.forEach(function (h) {
    var a = document.createElement('a');
    a.className = 'anchor';
    a.href = '#' + h.id;
    a.setAttribute('aria-label', 'Link to this section');
    a.textContent = '#';
    h.appendChild(a);
    if (toc) {
      var link = document.createElement('a');
      link.href = '#' + h.id;
      link.textContent = h.firstChild ? h.childNodes[0].textContent : h.textContent;
      if (h.tagName === 'H3') link.className = 'h3';
      toc.appendChild(link);
    }
  });
  if (toc && headings.length > 1) toc.hidden = false;

  content.querySelectorAll('div.highlighter-rouge').forEach(function (block) {
    var code = block.querySelector('code');
    if (!code || !navigator.clipboard) return;
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'copy-btn';
    button.textContent = 'Copy';
    button.addEventListener('click', function () {
      navigator.clipboard.writeText(code.innerText).then(function () {
        button.textContent = 'Copied';
        setTimeout(function () { button.textContent = 'Copy'; }, 1500);
      });
    });
    block.appendChild(button);
  });
})();
