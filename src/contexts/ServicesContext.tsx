import type React from 'react';
import { createContext, useContext, useMemo } from 'react';
import type { AppServices } from '@/services/interfaces';
import { createAppServices } from '@/services/container';

const ServicesContext = createContext<AppServices | null>(null);

export interface ServicesProviderProps {
  services?: AppServices;
  children: React.ReactNode;
}

export function ServicesProvider({
  services,
  children,
}: ServicesProviderProps): React.ReactElement {
  const value = useMemo(() => services ?? createAppServices(), [services]);
  return <ServicesContext.Provider value={value}>{children}</ServicesContext.Provider>;
}

export function useServices(): AppServices {
  const ctx = useContext(ServicesContext);
  if (!ctx) {
    throw new Error('useServices must be used within a ServicesProvider.');
  }
  return ctx;
}
