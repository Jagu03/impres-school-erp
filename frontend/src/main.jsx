import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from './auth.jsx';
import { ThemeProvider } from './theme.jsx';
import './vendor.css';     // Bootstrap 5 + Tailwind CSS 4 (tw: prefix), below the app's own styles
import './styles.css';
import 'bootstrap/dist/js/bootstrap.bundle.min.js';   // Bootstrap widgets: modal, dropdown, tooltip, toast …

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  </React.StrictMode>
);
