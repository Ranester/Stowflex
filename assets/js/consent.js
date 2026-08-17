// Minimal cookie consent banner. Stores the choice in localStorage and
// broadcasts a 'stowflex-consent-granted' event that analytics.js listens
// for — nothing that sets non-essential cookies should run before that.
(function () {
  'use strict';
  var STORAGE_KEY = 'stowflex-cookie-consent';

  function getConsent() {
    try { return localStorage.getItem(STORAGE_KEY); } catch (e) { return null; }
  }
  function setConsent(value) {
    try { localStorage.setItem(STORAGE_KEY, value); } catch (e) {}
  }

  document.addEventListener('DOMContentLoaded', function () {
    var banner = document.getElementById('cookie-banner');
    if (!banner) return;

    var existing = getConsent();
    if (existing === 'granted') {
      document.dispatchEvent(new CustomEvent('stowflex-consent-granted'));
      return;
    }
    if (existing === 'denied') return;

    banner.classList.add('show');
    document.body.classList.add('cookie-banner-open');

    var accept = document.getElementById('cookie-accept');
    var decline = document.getElementById('cookie-decline');

    function dismiss() {
      banner.classList.remove('show');
      document.body.classList.remove('cookie-banner-open');
    }

    if (accept) accept.addEventListener('click', function () {
      setConsent('granted');
      dismiss();
      document.dispatchEvent(new CustomEvent('stowflex-consent-granted'));
    });
    if (decline) decline.addEventListener('click', function () {
      setConsent('denied');
      dismiss();
    });
  });
})();
