# Peninsula iPhone app

The App Store version of the Peninsula app. It opens www.peninsulastars.com/app/ inside a native iPhone and iPad
app, with its own icon (teal and gold "P"), a teal opening screen, and access to the camera, photos and microphone
for adding photos and videos of homes. Any change to the website shows in the app straight away: no new App
Store version is needed for normal updates.

- App name: **Peninsula** · Bundle ID: **com.orlaproperties.peninsula** · Version 1.0 · iOS 15 or later
- Built with Capacitor 8 (Swift Package Manager, no CocoaPods needed)

## What you need

1. A **Mac** with **Xcode** (free from the Mac App Store, version 16 or later).
2. An **Apple Developer account** for Orla Properties ($99 a year, developer.apple.com/programs/enroll).
   A company account needs the company's D-U-N-S number (Apple helps you get one for free).
3. **Node.js** on the Mac (nodejs.org, the LTS version).

## Build and send to Apple (about 30 minutes the first time)

1. Download this repository to the Mac (GitHub › Code › Download ZIP, or `git clone`), branch
   `claude/chat-data-sales-extraction-xoowyt`.
2. Open **Terminal**, go to the `ios-app` folder and run:
   ```
   npm install
   npx cap sync ios
   npx cap open ios
   ```
   Xcode opens the project.
3. In Xcode, click **App** (top left) › **Signing & Capabilities** › choose your **Team** (Orla Properties).
   Leave "Automatically manage signing" on.
4. Try it: connect your iPhone with a cable, choose it at the top, press **▶ Run**.
5. On **appstoreconnect.apple.com** › **Apps** › **+** › New App: platform iOS, name **Peninsula**,
   bundle ID **com.orlaproperties.peninsula**, SKU `peninsula-1`.
6. Back in Xcode: at the top choose **Any iOS Device (arm64)**, then **Product › Archive**. When it finishes,
   click **Distribute App › App Store Connect › Upload**.
7. In App Store Connect, fill in the listing (text below), add screenshots, choose the build, and
   **Submit for Review**. Apple usually replies within 1–3 days.

## App Store listing (ready to paste)

**Subtitle:** Homes at the Peninsula, Dubai

**Description:**
Find your home at the Peninsula, the five waterfront buildings by Select Group on the Dubai Canal in Business Bay.

• Every available home for sale and rent, with real photos, videos and floor plans
• Prices checked against the latest DLD registered deals
• Answer four questions and get three homes picked for you
• Save a shortlist and book a viewing in one tap
• Talk to your Orla Properties agent directly on WhatsApp

For the Orla Properties team: manage listings, clients, viewings and weekly performance in one place.

**Keywords:** Dubai, Business Bay, Peninsula, apartments, rent, buy, property, real estate, Dubai Canal, Select Group

**Category:** Lifestyle (secondary: Business) · **Age rating:** 4+

**Privacy:** the app collects contact info (name, email, phone) when people create an account or book a
viewing, used only to contact them about homes; no tracking, no advertising.
Privacy policy URL: **https://www.peninsulastars.com/privacy/**

**Review notes for Apple:** give a demo agent account (email and password) so the reviewer can see the team
features: listings, clients, photos and video uploads, viewing requests.

## Screenshots Apple needs

Ready in `store-screenshots/`: 5 for the 6.9" iPhone (1320 × 2868) and 5 for the 13" iPad (2064 × 2752), in this order:
welcome, homes (real photos first), a home page, Find my home, and the team race. Drag them into App Store Connect in that order.
Retake them once your real homes are back, so they show your current listings.

## Good to know

- Apple sometimes refuses apps that are "only a website". This app uses the camera, photos, microphone and
  notifications for the team, which helps. If Apple asks for more native features, ask Claude to add push
  notifications through Apple or offline saved homes.
- To change the icon or opening screen: replace the images in `ios/App/App/Assets.xcassets`.
