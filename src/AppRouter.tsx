import React from 'react';
import { BrowserRouter, HashRouter, Routes, Route, Navigate, useLocation, useNavigationType } from 'react-router-dom';
import App from './App';
import EchoLand from './pages/EchoLand';
import LoginPage from './pages/LoginPage';
import SignupPage from './pages/SignupPage';
import ResetPasswordPage from './pages/ResetPasswordPage';
import VerifyEmailPage from './pages/VerifyEmailPage';
import AuthActionPage from './pages/AuthActionPage';
import SubscriptionPage from './components/SubscriptionPage';
import PrivacyPolicy from './components/PrivacyPolicy';
import TermsOfService from './components/TermsOfService';
import LoadingDemo from './components/LoadingDemo';
import { User } from './types';
import StoryPage from './pages/StoryPage';
import SeoLandingPage from './pages/SeoLandingPage';
import { updateSubscriptionState } from './services/subscriptionService';
import { UserProvider, useUser } from './contexts/UserContext';
import { getInternalUrl, getOfficialWebUrl } from './services/environmentService';

import JumpStarLoading from './components/common/JumpStarLoading';

/**
 * Ensures the page scrolls to top when a new route is navigated to,
 * but allows the browser to restore scroll position when using back/forward buttons.
 */
const ScrollToTop: React.FC = () => {
  const { pathname } = useLocation();
  const action = useNavigationType();

  React.useEffect(() => {
    if (action !== 'POP') {
      window.scrollTo(0, 0);
    }
  }, [pathname, action]);

  return null;
};

/**
 * Redirects already-authenticated users away from auth pages.
 * Shows a loading state while Firebase auth is being checked.
 */
const GuestRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAuthChecking } = useUser();
  if (isAuthChecking) return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center bg-[#FBFBFE] dark:bg-[#0A0A0B] z-[1000]">
      <JumpStarLoading caption="正在检查安全状态..." />
    </div>
  );
  if (user) {
    if (!user.emailVerified) return <Navigate to="/verify-email" replace />;
    
    // Redirect to subscription if they clicked a pricing plan before logging in
    if (sessionStorage.getItem('redirect_after_login_to_pricing') === 'true') {
      sessionStorage.removeItem('redirect_after_login_to_pricing');
      return <Navigate to="/subscription" replace />;
    }
    
    return <Navigate to="/cove" replace />;
  }
  return <>{children}</>;
};

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAuthChecking } = useUser();
  const location = useLocation();

  if (isAuthChecking) return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center bg-[#FBFBFE] dark:bg-[#0A0A0B] z-[1000]">
      <JumpStarLoading caption="Starting your day softly..." />
    </div>
  );
  
  if (!user) {
    return <Navigate to="/signup" state={{ from: location }} replace />;
  }
  
  // STABILITY FIX: If the user is verified, let them pass.
  // If we are ALREADY on a /cove path, do NOT kick the user out just because of a transient state update
  // unless we are absolutely sure they are logged out.
  const isCovePath = location.pathname.startsWith('/cove');
  const isVerified = user.emailVerified === true;

  if (!isVerified) {
    // If we are already in Cove, and a background update happens, 
    // we give it a "grace period" or check if it's just a transient false.
    if (isCovePath) {
      console.log('[ProtectedRoute] User in Cove but emailVerified is false. Checking for transient state...');
      // If we have a local record of being verified, trust it.
      const savedUser = localStorage.getItem('focus_tab_user');
      if (savedUser && JSON.parse(savedUser).emailVerified === true) {
        console.log('[ProtectedRoute] Trusting local storage verification to prevent flicker.');
        return <>{children}</>;
      }
    }

    if (location.pathname === '/verify-email') return <>{children}</>;
    return <Navigate to="/verify-email" replace />;
  }
  
  return <>{children}</>;
};

const RootRedirect: React.FC = () => {
  const { user, isAuthChecking } = useUser();
  const location = useLocation();

  if (isAuthChecking) {
    return (
      <div className="min-h-screen w-full flex flex-col items-center justify-center bg-[#FBFBFE] dark:bg-[#0A0A0B] z-[1000]">
        <JumpStarLoading caption="Starting your day softly..." />
      </div>
    );
  }

  if (user) {
    // If logged in but NOT verified, allow them to stay on the landing page (App)
    if (!user.emailVerified) return <App key="root-app" />;
    
    // Redirect to subscription if they clicked a pricing plan before logging in
    if (sessionStorage.getItem('redirect_after_login_to_pricing') === 'true') {
      sessionStorage.removeItem('redirect_after_login_to_pricing');
      return <Navigate to="/subscription" replace />;
    }
    
    return <Navigate to="/cove" replace />;
  }
  return <App key="root-app" />;
};

const SubscriptionRoute: React.FC = () => {
  const { user, setUser } = useUser();
  const isExtension =
    typeof window !== 'undefined' && window.location.protocol === 'chrome-extension:';

  React.useEffect(() => {
    if (isExtension) {
      window.location.replace(getInternalUrl('/subscription'));
    }
  }, [isExtension]);

  if (isExtension) {
    return (
      <div className="min-h-screen w-full flex flex-col items-center justify-center bg-[#FBFBFE] dark:bg-[#0A0A0B]">
        <JumpStarLoading caption="Opening secure checkout on startlytab.com..." />
      </div>
    );
  }

  const handleSubscriptionUpdate = async (updatedUser: User) => {
    if (updatedUser.id) {
      await updateSubscriptionState(updatedUser.id, {
        isSubscribed: updatedUser.isSubscribed || false,
        subscriptionPlan: updatedUser.subscriptionPlan || 'free',
        subscriptionStatus: updatedUser.subscriptionStatus || 'active',
        subscriptionExpiresAt: updatedUser.subscriptionExpiresAt || null,
      }, updatedUser.email);
    }
    setUser(updatedUser, true, 'AppRouter:SubscriptionUpdate');
  };

  return <SubscriptionPage user={user} onSubscriptionUpdate={handleSubscriptionUpdate} />;
};

const PrivacyRoute: React.FC = () => {
  const isExtension =
    typeof window !== 'undefined' && window.location.protocol === 'chrome-extension:';

  React.useEffect(() => {
    if (!isExtension) {
      window.location.replace('/privacy.html');
    }
  }, [isExtension]);

  if (!isExtension) {
    return (
      <div className="min-h-screen w-full flex flex-col items-center justify-center bg-[#FBFBFE] dark:bg-[#0A0A0B]">
        <JumpStarLoading caption="Opening privacy policy..." />
      </div>
    );
  }

  return <PrivacyPolicy />;
};

const ExtensionAuthRedirectRoute: React.FC<{ path: string; caption: string }> = ({ path, caption }) => {
  const location = useLocation();

  React.useEffect(() => {
    const params = new URLSearchParams(location.search);

    if (!params.has('source')) {
      params.set('source', 'extension');
    }

    const extensionId = (window as any).chrome?.runtime?.id;
    if (extensionId && !params.has('ext_id')) {
      params.set('ext_id', extensionId);
    }

    const nextSearch = params.toString();
    const target = getOfficialWebUrl(`${path}${nextSearch ? `?${nextSearch}` : ''}`);
    window.location.replace(target);
  }, [location.search, path]);

  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center bg-[#FBFBFE] dark:bg-[#0A0A0B]">
      <JumpStarLoading caption={caption} />
    </div>
  );
};

const ExtensionAuthHandoffRoute: React.FC = () => {
  const { user, isAuthChecking } = useUser();
  const [handoffError, setHandoffError] = React.useState<string | null>(null);
  const attemptedUserId = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (isAuthChecking || !user?.id || attemptedUserId.current === user.id) return;

    attemptedUserId.current = user.id;
    const runtime = (window as any).chrome?.runtime;
    const extensionId = sessionStorage.getItem('ext_id')
      || import.meta.env.VITE_EXTENSION_ID
      || 'pfjfdnaopfaampmgaalfafhodcafbelm';
    sessionStorage.removeItem('from_extension');
    sessionStorage.removeItem('ext_id');

    if (!runtime?.sendMessage || !extensionId) {
      setHandoffError('The StartlyTab extension could not be reached. Open a new tab to continue.');
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setHandoffError('You are signed in, but StartlyTab took too long to reopen this tab. Open a new tab to continue.');
    }, 10000);

    runtime.sendMessage(extensionId, {
      type: 'AUTH_SYNC',
      user,
      token: localStorage.getItem('focus_tab_token'),
    }, (response: { success?: boolean; redirected?: boolean; error?: string } | undefined) => {
      window.clearTimeout(timeoutId);
      const runtimeError = runtime.lastError;
      if (runtimeError) {
        setHandoffError('You are signed in, but StartlyTab could not reopen this tab automatically. Open a new tab to continue.');
        return;
      }
      if (!response?.success) {
        setHandoffError(response?.error || 'StartlyTab could not finish the sign-in handoff. Open a new tab to continue.');
      } else if (!response.redirected) {
        setHandoffError('You are signed in. Open a new tab to continue in StartlyTab.');
      }
    });

    return () => window.clearTimeout(timeoutId);
  }, [isAuthChecking, user?.id]);

  if (!isAuthChecking && !user) {
    const extensionId = sessionStorage.getItem('ext_id');
    const params = new URLSearchParams({ source: 'extension' });
    if (extensionId) params.set('ext_id', extensionId);
    return <Navigate to={`/login?${params.toString()}`} replace />;
  }

  if (handoffError) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-[#FBFBFE] dark:bg-[#0A0A0B] px-6">
        <div className="max-w-md text-center">
          <img src="/icons/icon-128x128.png" alt="StartlyTab" className="w-16 h-16 mx-auto mb-6 rounded-2xl" />
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-white mb-3">You’re signed in</h1>
          <p className="text-gray-500 dark:text-gray-400 leading-relaxed mb-6">{handoffError}</p>
          <button
            type="button"
            onClick={() => {
              sessionStorage.removeItem('from_extension');
              sessionStorage.removeItem('ext_id');
              window.location.assign('/cove');
            }}
            className="px-6 py-3 rounded-full bg-black text-white font-medium"
          >
            Continue on the website
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center bg-[#FBFBFE] dark:bg-[#0A0A0B]">
      <JumpStarLoading caption="Signed in. Returning to StartlyTab..." />
    </div>
  );
};

const AppRoutes: React.FC = () => {
  const location = useLocation();
  const isExtension =
    typeof window !== 'undefined' && !!(window as any).chrome?.runtime?.id;
  const sourceParams = new URLSearchParams(location.search);
  const isExtensionAuthHandoff = !isExtension && (
    sourceParams.get('source') === 'extension'
    || sessionStorage.getItem('from_extension') === 'true'
  );

  React.useLayoutEffect(() => {
    if (isExtension || sourceParams.get('source') !== 'extension') return;
    sessionStorage.setItem('from_extension', 'true');
    const extensionId = sourceParams.get('ext_id');
    if (extensionId) sessionStorage.setItem('ext_id', extensionId);
  }, [isExtension, location.search]);

  return (
    <>
      <ScrollToTop />
      <Routes>
        {/* Root: send logged-in users to /cove, others to App (landing) */}
        <Route path="/" element={<RootRedirect />} />

        {/* Auth pages — only accessible when NOT logged in */}
        <Route
          path="/login"
          element={
            isExtension
              ? <ExtensionAuthRedirectRoute path="/login" caption="Opening secure sign-in on startlytab.com..." />
              : <GuestRoute><LoginPage /></GuestRoute>
          }
        />
        <Route
          path="/signup"
          element={
            isExtension
              ? <ExtensionAuthRedirectRoute path="/signup" caption="Opening secure sign-up on startlytab.com..." />
              : <GuestRoute><SignupPage /></GuestRoute>
          }
        />
        <Route
          path="/reset-password"
          element={
            isExtension
              ? <ExtensionAuthRedirectRoute path="/reset-password" caption="Opening password reset on startlytab.com..." />
              : <GuestRoute><ResetPasswordPage /></GuestRoute>
          }
        />
        <Route
          path="/verify-email"
          element={
            isExtension
              ? <ExtensionAuthRedirectRoute path="/verify-email" caption="Opening email verification on startlytab.com..." />
              : <VerifyEmailPage />
          }
        />
        <Route
          path="/auth/action"
          element={
            isExtension
              ? <ExtensionAuthRedirectRoute path="/auth/action" caption="Opening secure account action on startlytab.com..." />
              : <AuthActionPage />
          }
        />

        {/* Main app */}
        <Route
          path="/cove/*"
          element={
            isExtensionAuthHandoff
              ? <ExtensionAuthHandoffRoute />
              : <ProtectedRoute><App key="cove-app" /></ProtectedRoute>
          }
        />

        {/* Other pages */}
        <Route path="/subscription" element={<SubscriptionRoute />} />
        <Route path="/loading-demo" element={<LoadingDemo />} />
        <Route path="/echo-land" element={<EchoLand />} />
        <Route path="/privacy" element={<PrivacyRoute />} />
        <Route path="/terms" element={<TermsOfService />} />
        <Route path="/stories/:slug" element={<StoryPage />} />

        {/* SEO Landing Pages */}
        <Route path="/use-cases/:slug" element={<SeoLandingPage />} />
        <Route path="/compare/:slug" element={<SeoLandingPage />} />
        <Route path="/features/:slug" element={<SeoLandingPage />} />
        <Route path="/workflows/:slug" element={<SeoLandingPage />} />

        {/* Catch-all */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
};

const AppRouter: React.FC = () => {
  // @ts-ignore
  const isExtension = typeof chrome !== 'undefined' && !!chrome.runtime?.id;

  if (isExtension) {
    return (
      <HashRouter>
        <UserProvider>
          <AppRoutes />
        </UserProvider>
      </HashRouter>
    );
  }

  return (
    <BrowserRouter>
      <UserProvider>
        <AppRoutes />
      </UserProvider>
    </BrowserRouter>
  );
};

export default AppRouter;
