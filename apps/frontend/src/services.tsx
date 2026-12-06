import { createContext, useContext, type ReactNode } from 'react';
import type { ApiClient } from './api/client.ts';
import type { ConnectFn } from './live/connection.ts';
import type { Session } from './session.ts';

/**
 * The app's dependencies, provided once at the root. Pages ask for what they need with
 * useServices() instead of constructing clients themselves — the React equivalent of
 * dependency injection, and what lets tests swap in fakes.
 */
export interface Services {
  readonly api: ApiClient;
  readonly connect: ConnectFn;
  readonly session: Session;
  readonly now: () => number;
}

const ServicesContext = createContext<Services | null>(null);

export function ServicesProvider({
  services,
  children,
}: {
  services: Services;
  children: ReactNode;
}) {
  return <ServicesContext value={services}>{children}</ServicesContext>;
}

export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (!services) throw new Error('useServices must be used inside <ServicesProvider>');
  return services;
}
