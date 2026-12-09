/* T-110: the WKWebView's CSS safe area can be zero while native chrome still
   reserves a column. Run after native-chrome-shell.js, with dqsafe=0,0,34,0.
   Keep the real chrome.layout contract, rather than injecting --sr directly. */
(function () {
  var call = window.NWEB_NATIVE_CALL;
  window.NWEB_NATIVE_CALL = function (type, payload) {
    return call(type, payload).then(function (receipt) {
      if (type === 'chrome.set') setTimeout(function () {
        document.documentElement.style.setProperty('--sim-r', '0px');
        window.__NCSHELL.layout({top: 0, right: 84, bottom: 0, left: 0});
      }, 0);
      return receipt;
    });
  };
})();
