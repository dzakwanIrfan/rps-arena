import { getAuthState, subscribeAuth } from '../ags/auth';
import { startStage, stopStage } from './controller';

// ADR 015: wires the stage to the signed-in app once, at module level like audio/installDirector.ts, so StrictMode's
// double effects can never install it twice. main.tsx calls it for the app only; the #__ui gallery drives the
// controller by hand. Until a surface is rolled out (stage/rollout.ts) the decision is flat without any probe, so
// three.js is never downloaded unless ?stage=3d (or the E2E override) asks for it.

let stop: (() => void) | null = null;

export function installStage(): void {
  if (stop || typeof document === 'undefined') return;
  let signedIn = false;
  const onAuth = () => {
    const now = getAuthState().kind === 'signed-in';
    if (now === signedIn) return;
    signedIn = now;
    if (now) void startStage('duel');
    else stopStage();
  };
  const unsubscribe = subscribeAuth(onAuth);
  onAuth();
  stop = () => {
    unsubscribe();
    stopStage();
  };
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    stop?.();
    stop = null;
  });
}
