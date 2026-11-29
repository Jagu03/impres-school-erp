import React from 'react';
import ReactDOM from 'react-dom/client';
import '../vendor.css';
import '../styles.css';
import AmcConsole from './AmcConsole.jsx';

/*
 * Vendor-only AMC console (amc-console.html). It is NOT part of the school build: `npm run build` leaves it out;
 * `npm run build:console` adds it for the vendor's console server. Its API (/api/vendor) answers 404 unless the
 * server has Vendor:ConsoleEnabled = true.
 */
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AmcConsole />
  </React.StrictMode>
);
