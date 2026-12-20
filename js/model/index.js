/* FabKit Paint-Lab-96 - assembles the global PaintLab namespace.
 * Browser: load geometry.js, spray.js, changeover.js, delivery.js, health.js, then index.js (classic <script src>).
 * Node: require('./js/model/index.js') returns the same object.
 */
(function (root) {
  'use strict';
  var PL = root.PaintLab = root.PaintLab || {};
  if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
    PL.geometry = require('./geometry.js');
    PL.spray = require('./spray.js');
    PL.changeover = require('./changeover.js');
    PL.delivery = require('./delivery.js');
    PL.health = require('./health.js');
  }
  ['geometry', 'spray', 'changeover', 'delivery', 'health'].forEach(function (k) {
    if (!PL[k]) throw new Error('PaintLab.' + k + ' missing: load js/model/' + k + '.js before index.js');
  });
  PL.version = 'Paint-Lab-96 model 1.0';
  PL.labels = {
    CALCULATED: 'live model result',
    ASSUMPTION: 'stated teaching value',
    ILLUSTRATION: 'drawing or cosmetic colour',
    REFERENCE: 'saved study result or the fixed HD render'
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = PL;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
