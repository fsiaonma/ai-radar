'use strict';
// Article pages are plain HTML. This runs before the first paint so a reader who chose the
// dark theme on the site never sees a white flash.
try {
  if (JSON.parse(localStorage.getItem('radar:dark'))) document.documentElement.classList.add('dark');
} catch {}
// Show the forwarding hint only in the app whose menu it describes.
document.addEventListener('DOMContentLoaded', () => {
  const tip = document.querySelector('.read-tip');
  if (tip && /MicroMessenger/i.test(navigator.userAgent)) tip.hidden = false;
});
