// Guest-first auth: an anonymous Supabase session is created on first launch;
// Apple/Google sign-in *links* onto it so swipe history survives the upgrade.
// Requires "manual linking" enabled in the Supabase project (Auth settings)
// and flowType: 'pkce' on the client.

import * as AppleAuthentication from 'expo-apple-authentication';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import type { Session } from '@supabase/supabase-js';
import { create } from 'zustand';
import { supabase } from '@/lib/supabase';
import { identifyPurchaser } from '@/lib/purchases';

interface AuthState {
  session: Session | null;
  isGuest: boolean;
  initializing: boolean;
  bootstrap: () => Promise<void>;
  signInWithApple: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
}

// Idempotent bootstrap: StrictMode double-effects and fast refresh must not
// register duplicate listeners or race two anonymous sign-ins.
let bootstrapPromise: Promise<void> | null = null;

// linkIdentity/signInWithOAuth on native return a URL; the browser round-trip
// and code exchange are ours to drive.
async function completeOAuthInBrowser(authUrl: string, redirectTo: string): Promise<void> {
  const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectTo);
  if (result.type !== 'success') return; // user dismissed the sheet
  const code = new URL(result.url).searchParams.get('code');
  if (!code) throw new Error('No auth code returned');
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) throw error;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  session: null,
  isGuest: true,
  initializing: true,

  bootstrap: () => {
    if (bootstrapPromise) return bootstrapPromise;
    bootstrapPromise = (async () => {
      const { data } = await supabase.auth.getSession();
      let session = data.session;

      if (!session) {
        const { data: anon, error } = await supabase.auth.signInAnonymously();
        if (error) {
          bootstrapPromise = null; // allow retry on next call
          throw error;
        }
        session = anon.session;
      }

      set({
        session,
        isGuest: Boolean(session?.user.is_anonymous),
        initializing: false,
      });

      if (session) await identifyPurchaser(session.user.id);

      supabase.auth.onAuthStateChange((_event, next) => {
        set({ session: next, isGuest: Boolean(next?.user.is_anonymous) });
        if (next) void identifyPurchaser(next.user.id);
      });
    })();
    return bootstrapPromise;
  },

  signInWithApple: async () => {
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
    });
    if (!credential.identityToken) throw new Error('No identity token from Apple');

    const { session } = get();
    if (session?.user.is_anonymous) {
      // Link onto the guest account so history is preserved. linkIdentity is
      // an OAuth flow: open the returned URL and exchange the code ourselves.
      const redirectTo = Linking.createURL('auth/callback');
      const { data, error } = await supabase.auth.linkIdentity({
        provider: 'apple',
        options: { redirectTo, skipBrowserRedirect: true },
      });
      if (error || !data?.url) {
        // Identity already belongs to another account (or linking disabled):
        // sign into that account instead. Guest data stays behind by design.
        const { error: signInError } = await supabase.auth.signInWithIdToken({
          provider: 'apple',
          token: credential.identityToken,
        });
        if (signInError) throw signInError;
        return;
      }
      await completeOAuthInBrowser(data.url, redirectTo);
    } else {
      const { error } = await supabase.auth.signInWithIdToken({
        provider: 'apple',
        token: credential.identityToken,
      });
      if (error) throw error;
    }
  },

  signInWithGoogle: async () => {
    const redirectTo = Linking.createURL('auth/callback');
    const { session } = get();

    if (session?.user.is_anonymous) {
      const { data, error } = await supabase.auth.linkIdentity({
        provider: 'google',
        options: { redirectTo, skipBrowserRedirect: true },
      });
      if (error) throw error;
      if (data?.url) await completeOAuthInBrowser(data.url, redirectTo);
      return;
    }

    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo, skipBrowserRedirect: true },
    });
    if (error) throw error;
    await completeOAuthInBrowser(data.url, redirectTo);
  },

  signOut: async () => {
    // Signing out a guest would orphan their data forever (no credentials to
    // return). The UI hides the button for guests; this is the backstop.
    if (get().session?.user.is_anonymous) return;
    await supabase.auth.signOut();
    // Immediately re-establish a guest session so the app keeps working.
    const { data, error } = await supabase.auth.signInAnonymously();
    if (error) throw error;
    set({ session: data.session, isGuest: true });
  },
}));
