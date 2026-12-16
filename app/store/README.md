# Releasing the app

What is needed to put a new version on Google Play.

## Once: the signing key

```
keytool -genkeypair -v -keystore app/release.jks -alias tvbox -keyalg RSA -keysize 2048 -validity 10000
```

Copy `app/keystore.properties.example` to `app/keystore.properties` and fill in
the two passwords. Neither file is in the repository. Keep a copy of the
keystore and its passwords somewhere safe: with Play App Signing switched on, a
lost upload key can be replaced, but only through Google's support.

## Once: let the code on the TV open the app

The code on the TV is a link to `https://www.fullstackproducts.com.au/tv`. Android
only hands that link straight to the app when the website vouches for the key the
app is signed with. The website's `public/.well-known/assetlinks.json` lists the
fingerprints. Add the SHA-256 of the upload key from above, and the one Google
shows under Play Console, Setup, App signing, since Google signs what people
install with its own key.

```
keytool -list -v -keystore fsp-tv-box-upload.jks -alias upload | grep SHA256
```

## Each release

1. Raise `versionCode` by one and set `versionName` in `app/app/build.gradle.kts`.
2. Build the bundle:

   ```
   cd app
   ./gradlew bundleRelease
   ```

   It is written to `app/app/build/outputs/bundle/release/app-release.aab`.
3. Try the release build on a phone before uploading. Shrinking can break
   things the debug build does not show: `./gradlew installRelease`.
4. Upload the bundle in the Play Console, to internal testing first.

## The store page

`listing.md` has the text and the answers for the forms. `icon-512.png`,
`feature-1024x500.png` and `screenshots/` are the pictures.
