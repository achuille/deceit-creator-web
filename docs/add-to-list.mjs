// Look up the current model at the moment of activation. A magazine belongs
// to the same kit as its parent model. No second catalog request is needed.
const link = document.getElementById('add-to-list');
const preview = window.__creatorPages;
if (link && preview) {
  preview.ready
    .then(() => {
      link.textContent = 'Add to list';
      link.setAttribute('aria-label', 'Add current model to kit list');
      function update() {
        const { model, part } = preview.state;
        const params = new URLSearchParams({ add: model });
        if (part) params.set('part', part);
        link.href = model ? './plan.html#' + params : './plan.html';
      }
      update();
      link.addEventListener('click', update);
      link.addEventListener('contextmenu', update);
      link.addEventListener('pointerdown', update);
      link.addEventListener('focus', update);
    })
    .catch(() => {
      /* Keep the independent list accessible if the preview fails. */
    });
}
