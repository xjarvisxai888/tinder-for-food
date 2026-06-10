// Guest-first auth: an anonymous Supabase session is created on first launch;
// Apple/Google sign-in *links* onto it so swipe history survives the upgrade.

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

export const useAuthStore = create<AuthState>((set, get) => ({
  session: null,
  isGuest: true,
  initializing: true,

  bootstrap: async () => {
    const { data } = await supabase.auth.getSession();
    let session = data.session;

    if (!session) {
      const { data: anon, error } = await supabase.auth.signInAnonymously();
      if (error) throw error;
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
      // Link identity onto the guest account: history is preserved.
      const { error } = await supabase.auth.linkIdentity({ provider: 'apple' });
      if (error) {
        // Fallback: identity already belongs to another account — sign into it.
        const { error: signInError } = await supabase.auth.signInWithIdToken({
          provider: 'apple',
          token: credential.identityToken,
        });
        if (signInError) throw signInError;
      }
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
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo, skipBrowserRedirect: true },
    });
    if (error) throw error;

    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (result.type !== 'success') return;

    const params = new URL(result.url).searchParams;
    const code = params.get('code');
    if (code) {
      const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
      if (exchangeError) throw exchangeError;
    }
  },

  signOut: async () => {
    await supabase.auth.signOut();
    // Immediately re-establish a guest session so the app keeps working.
    const { data, error } = await supabase.auth.signInAnonymously();
    if (error) throw error;
    set({ session: data.session, isGuest: true });
  },
}));
