# Enabling Google Sign-In on an Expo Android App

Complete Step-by-Step Guide: Credentials, Keystores, Configuration & Implementation

> **Prerequisite: Expo Development Build Required**
> Native Google Sign-In relies on custom native Android code and Google Play Services. It will not work in Expo Go. You must compile a custom Development Build locally or via EAS Build.

---

## Part 1: Non-Code Setup (Credentials, Keys & Secrets)

Complete all steps in Part 1 before modifying your React Native application code. You will collect two critical OAuth Client IDs and bind your Android signing certificate to Google Cloud.

### Step 1: Define Your Android Package Name

Google binds your OAuth credentials to your exact Android application ID. Decide on a reverse-domain package identifier (for example, `com.yourcompany.yourapp`) and ensure it matches across your Expo config and Google Cloud Console.

### Step 2: Obtain Your Android Keystore SHA-1 Fingerprint

Google verifies the authenticity of your Android app using the SHA-1 certificate fingerprint of the keystore used to sign your APK/AAB. You need to retrieve this fingerprint based on how you build your app.

**Option A: Using Expo Application Services (EAS Build)**

1. Run `eas credentials` in your project terminal.
2. Select **Android**, then select your build profile (e.g., `development` or `production`).
3. Select **Keystore: Manage everything needed to build your project**.
4. Copy the **SHA-1 Fingerprint** value displayed (format: `AA:BB:CC:11:22...`).

**Option B: Building Locally (Debug Keystore)**

1. If you have not prebuilt your native folder yet, run `npx expo prebuild --platform android` so Expo generates `android/app/debug.keystore`.
2. Run the Java keytool command in your terminal:

   ```bash
   keytool -keystore android/app/debug.keystore -list -v
   ```

3. When prompted for the keystore password, enter `android`.
4. Locate the **Certificate fingerprints** section and copy the **SHA1** string.

> **Production / Google Play Store Note**
> When you publish to Google Play, Google Play App Signing re-signs your app with a separate production key. You must go to **Google Play Console → Setup → App signing**, copy the **App signing key certificate SHA-1**, and add a second Android OAuth Client ID in Google Cloud for production, otherwise sign-in will fail with `DEVELOPER_ERROR`.

### Step 3: Create a Google Cloud Project & Configure OAuth Consent Screen

1. Open the Google Cloud Console (`console.cloud.google.com`) and create a new project (or select an existing one).
2. In the left sidebar, navigate to **APIs & Services → OAuth consent screen**.
3. Choose **External** as the User Type (unless your app is strictly for internal Google Workspace users) and click **Create**.
4. Fill in the required App information:
   - **App name:** The name displayed to users on the Google sign-in prompt.
   - **User support email:** Your developer or support email address.
   - **Developer contact information:** Your email address.
5. Click **Save and Continue** through the Scopes screen (default email/profile/openid scopes are sufficient for basic sign-in).
6. On the **Test users** screen, click **+ Add Users** and add every Gmail address you plan to use while testing in development. While the app status is *Testing*, unlisted Google accounts will be blocked from signing in.
7. Click **Save and Continue**, review the summary, and return to the dashboard.

### Step 4: Generate OAuth 2.0 Client IDs (Android + Web)

You must create two separate OAuth Client IDs in the same Google Cloud project.

1. Go to **APIs & Services → Credentials**.
2. Click **+ Create Credentials → OAuth client ID**.
3. Create the **Android Client ID**:
   - **Application type:** Select **Android**.
   - **Name:** Enter a descriptive label (e.g., `Expo Android Dev`).
   - **Package name:** Enter your exact Android package name (e.g., `com.yourcompany.yourapp`).
   - **SHA-1 certificate fingerprint:** Paste the SHA-1 fingerprint obtained in Step 2.
   - Click **Create**. (You do not need to copy this ID into your JS code; Google matches it automatically via your package name and signing key.)

**Create the Web Application Client ID:**

1. Click **+ Create Credentials → OAuth client ID** again.
2. **Application type:** Select **Web application**.
3. **Name:** Enter a descriptive label (e.g., `Expo Web Client for ID Tokens`).
4. Leave **Authorized JavaScript origins** and **Redirect URIs** blank unless required by your backend.
5. Click **Create**.
6. Copy the **Client ID** (ends in `.apps.googleusercontent.com`). This is your `webClientId`.

### Step 5: Store Your Secrets & Identifiers Safely

Keep track of the credentials generated in Part 1 and store them in an environment file (`.env`) rather than hardcoding them into source control:

| Credential / Config | Where to Get It | Where It Goes |
| --- | --- | --- |
| Android Package Name | Defined by you (e.g., `com.company.app`) | `app.json` & Android OAuth Client |
| SHA-1 Fingerprint | `eas credentials` or `keytool` | Android OAuth Client in Google Cloud |
| Web Client ID | Google Cloud → Web OAuth Client | `.env` (`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`) |
| Web Client Secret | Google Cloud → Web OAuth Client | Backend server only (e.g., Supabase/Firebase/Node). **Never put in mobile app code.** |

Create a `.env` file in your project root (and ensure `.env` is listed in `.gitignore`):

```env
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=1234567890-abcdefg.apps.googleusercontent.com
```

---

## Part 2: Project Configuration & Installation

### Step 6: Install the Native Google Sign-In Package

Install `@react-native-google-signin/google-signin` using the Expo CLI so it resolves a version compatible with your Expo SDK:

```bash
npx expo install @react-native-google-signin/google-signin
```

### Step 7: Configure `app.json` (or `app.config.js`)

Register the package name and add the library's config plugin inside your Expo configuration file:

```json
{
  "expo": {
    "name": "YourApp",
    "slug": "your-app",
    "android": {
      "package": "com.yourcompany.yourapp"
    },
    "plugins": [
      "@react-native-google-signin/google-signin"
    ]
  }
}
```

---

## Part 3: Code Implementation

### Step 8: Initialize and Trigger Google Sign-In

Configure `GoogleSignin` once when your app mounts (e.g., in your root layout or authentication screen) using your Web Client ID, then trigger the sign-in flow on button press:

```tsx
import React, { useEffect } from 'react';
import { View, Alert } from 'react-native';
import {
  GoogleSignin,
  GoogleSigninButton,
  statusCodes,
} from '@react-native-google-signin/google-signin';

export default function GoogleAuthScreen() {
  useEffect(() => {
    GoogleSignin.configure({
      webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
      offlineAccess: true, // Optional: required if your backend needs a serverAuthCode
    });
  }, []);

  const handleGoogleSignIn = async () => {
    try {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      const response = await GoogleSignin.signIn();

      if (response.data) {
        const { idToken, user } = response.data;
        console.log('Signed in user:', user.email);
        console.log('ID Token for backend:', idToken);
        // Send idToken to your authentication backend (Firebase, Supabase, Clerk, etc.)
      }
    } catch (error: any) {
      if (error.code === statusCodes.SIGN_IN_CANCELLED) {
        console.log('User cancelled the login flow');
      } else if (error.code === statusCodes.IN_PROGRESS) {
        console.log('Sign-in operation is already in progress');
      } else if (error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        Alert.alert('Error', 'Google Play Services not available or outdated');
      } else {
        console.error('Google Sign-In Error:', error);
        Alert.alert('Sign-In Failed', error.message || 'An unexpected error occurred');
      }
    }
  };

  return (
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
      <GoogleSigninButton
        size={GoogleSigninButton.Size.Wide}
        color={GoogleSigninButton.Color.Dark}
        onPress={handleGoogleSignIn}
      />
    </View>
  );
}
```

---

## Part 4: Build & Troubleshooting Checklist

### Step 9: Compile Your Custom Development Build

Whenever you install a native module or change `app.json` plugins, rebuild the native Android binary:

- **Local Build:** Run `npx expo prebuild --clean` followed by `npx expo run:android`.
- **EAS Cloud Build:** Run `eas build --profile development --platform android`, then download and install the generated APK onto your Android device or emulator.

### Common Errors & Quick Fixes

- **`DEVELOPER_ERROR` (Code 10):** Almost always caused by a mismatch between the SHA-1 fingerprint in Google Cloud and the keystore signing your APK, or passing the Android Client ID instead of the Web Client ID to `GoogleSignin.configure()`.
- **`idToken` is null:** Ensure you created a Web application OAuth Client ID and passed its exact string to `webClientId`.
- **Access blocked / Authorization Error:** Add your testing Google account under **OAuth consent screen → Test users** in Google Cloud Console.
