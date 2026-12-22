/**
 * Entry point for the web demo. Installs the browser backend in place of the Electron preload
 * bridge, then starts the same React app the desktop version uses.
 */
import { createWebBackend, clearWebDemo } from './backend'

window.ledgerdesk = createWebBackend()

const bar = document.getElementById('demo-bar')
bar?.querySelector('button')?.addEventListener('click', () => {
  if (confirm('Delete everything you changed in this demo and start again with the training company?')) {
    clearWebDemo()
    location.reload()
  }
})

void import('../main')
