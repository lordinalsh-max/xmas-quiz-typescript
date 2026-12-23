import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App.tsx';
import { createApiClient } from './api/client.ts';
import { loadConfig } from './config.ts';
import { createConnectFn } from './live/connection.ts';
import { ServicesProvider, type Services } from './services.tsx';
import { createSession } from './session.ts';
import { Snowfall } from './snow/Snowfall.tsx';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element');
const root = createRoot(container);

try {
  const config = await loadConfig();
  const services: Services = {
    api: createApiClient(config.httpApiUrl),
    connect: createConnectFn(config.wsUrl),
    session: createSession(),
    now: () => Date.now(),
  };
  root.render(
    <StrictMode>
      <Snowfall />
      <ServicesProvider services={services}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </ServicesProvider>
    </StrictMode>,
  );
} catch (error) {
  console.error(error);
  root.render(
    <main className="page">
      <h1>🎄 Christmas Quiz</h1>
      <p className="banner banner--error" role="alert">
        The quiz couldn&rsquo;t start. Please refresh the page.
      </p>
    </main>,
  );
}
