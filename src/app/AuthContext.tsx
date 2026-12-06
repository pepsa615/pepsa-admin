import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api, ApiError, setStepUpHandler, type Session } from '../core/api.js';
import { StepUpDialog } from '../components/StepUpDialog.js';

interface AuthState {
  session?: Session;
  loading: boolean;
  login(email: string, password: string): Promise<{ enrollment?: { secret: string; uri: string } }>;
  verifyMfa(code: string, recovery?: boolean): Promise<string[]>;
  completeMfaEnrollment(): Promise<void>;
  stepUp(code: string): Promise<void>;
  logout(): Promise<void>;
  can(permission: string): boolean;
}
const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>();
  const [loading, setLoading] = useState(true);
  const [stepUpPrompt, setStepUpPrompt] = useState<{
    resolve(): void;
    reject(error: Error): void;
  }>();
  useEffect(() => {
    api
      .session()
      .then(async (value) => {
        setSession(value);
        await api.csrf();
      })
      .catch((error) => {
        if (!(error instanceof ApiError) || error.status !== 401) console.error(error);
      })
      .finally(() => setLoading(false));
  }, []);

  // Keep the session cookie and absolute TTL warm while the tab is open.
  useEffect(() => {
    if (!session) return;
    const pingSession = () => {
      void api
        .keepAlive()
        .catch((error) => {
          if (error instanceof ApiError && error.status === 401) setSession(undefined);
        });
    };
    const refreshSession = () => {
      void api
        .session()
        .then(setSession)
        .catch((error) => {
          if (error instanceof ApiError && error.status === 401) setSession(undefined);
        });
    };
    pingSession();
    const timer = window.setInterval(pingSession, 4 * 60_000);
    const onFocus = () => {
      pingSession();
      refreshSession();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [session?.user.id]);
  useEffect(() => {
    let active: Promise<void> | undefined;
    setStepUpHandler(() => {
      if (active) return active;
      active = new Promise<void>((resolve, reject) => {
        setStepUpPrompt({
          resolve: () => {
            resolve();
            active = undefined;
          },
          reject: (error) => {
            reject(error);
            active = undefined;
          },
        });
      });
      return active;
    });
    return () => setStepUpHandler(undefined);
  }, []);
  const login = useCallback(
    async (email: string, password: string) => api.login(email, password),
    [],
  );
  const verifyMfa = useCallback(async (code: string, recovery = false) => {
    const result = recovery ? await api.recoverMfa(code) : await api.verifyMfa(code);
    if (!result.recoveryCodes.length) setSession(await api.session());
    return result.recoveryCodes;
  }, []);
  const completeMfaEnrollment = useCallback(async () => setSession(await api.session()), []);
  const stepUp = useCallback(async (code: string) => api.stepUp(code), []);
  const logout = useCallback(async () => {
    await api.logout();
    setSession(undefined);
  }, []);
  const value = useMemo<AuthState>(
    () => ({
      session,
      loading,
      login,
      verifyMfa,
      completeMfaEnrollment,
      stepUp,
      logout,
      can: (permission) =>
        Boolean(
          session?.permissions.includes(permission) || session?.permissions.includes('admin.super'),
        ),
    }),
    [session, loading, login, verifyMfa, completeMfaEnrollment, stepUp, logout],
  );
  return (
    <AuthContext.Provider value={value}>
      {children}
      {stepUpPrompt ? (
        <StepUpDialog
          close={() => {
            stepUpPrompt.reject(new ApiError(428, 'STEP_UP_CANCELLED', 'MFA verification cancelled'));
            setStepUpPrompt(undefined);
          }}
          completed={() => {
            stepUpPrompt.resolve();
            setStepUpPrompt(undefined);
          }}
        />
      ) : null}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const value = useContext(AuthContext);
  if (!value) throw new Error('AuthProvider is missing');
  return value;
};
