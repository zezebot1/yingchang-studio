'use strict';
// Embed the same artwork for the HTTP app, offline workbench and exported films.
const fs = require('node:fs');
const path = require('node:path');
const asset = (file, type) =>
  'data:image/' + type + ';base64,' + fs.readFileSync(path.join(__dirname, file)).toString('base64');
module.exports = {
  symbol: asset('brand-symbol.svg', 'svg+xml'),
  compact: asset('brand-compact.svg', 'svg+xml'),
  lockup: asset('brand-lockup.svg', 'svg+xml'),
  tab: asset('brand-tab.png', 'png'),
};
