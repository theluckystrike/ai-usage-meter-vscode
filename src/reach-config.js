'use strict';
// REACH1 (lane REACHE): this listing's Pro tools for the toolbar row and the Explorer entries (src/reach.js).
module.exports = {
  "prefix": "aiUsageMeter",
  "triesKey": "aiUsageMeter.proTries",
  "slot": "header.top",
  "tools": [
    {
      "id": "csv",
      "title": "Export Usage to CSV",
      "command": "aiUsageMeter.exportCsv",
      "rowOnly": true
    },
    {
      "id": "report",
      "title": "Usage Report",
      "command": "aiUsageMeter.usageReport",
      "rowOnly": true
    }
  ]
};
