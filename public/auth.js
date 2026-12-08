import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut }
  from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';

export function createSignIn(config) {
  const auth = getAuth(initializeApp(config));
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return {
    account: () => auth.currentUser,
    subscribe: onChange => onAuthStateChanged(auth, onChange),
    signIn: () => signInWithPopup(auth, provider),
    signOut: () => signOut(auth),
  };
}
