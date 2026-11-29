# Starlight Isle ✨

A cozy 3D open-world exploration game built with **Three.js**, **TypeScript**, **Vite**, and **Capacitor** for **iOS, Android, and Web**.

## Features
- **Custom Stylized 3D Character** modeled after your turnaround sheet (space buns, bangs, quilted lavender/rose/mint puffer jacket, procedural floral leggings, pink sneakers, blinking eyes, walk/run/jump/glide/wave animations) + **starlight parasol glider**.
- **Drop-in `.glb` / `.gltf` Swapper**: Drag and drop any `.glb` file onto the game window (or tap the **3D Model** button, or save it as `public/models/character.glb`) to hot-swap in a Tripo3D / Meshy / Blender mesh anytime.
- **5 Explorable Biomes**: Sunlit Meadow (cottage & spinning windmill), Whispering Forest (log bridge & fairy mushrooms), Golden Cove Beach (pier & lighthouse), Crystal Grove (glowing crystals & ancient arches), and Starlight Hilltop (lookout gazebo for gliding).
- **Friendly Wildlife & Collectibles**: 20 Golden Stars, 15 Glowing Fireflies, hopping bunnies, woodland deer, butterflies, and seagulls — wave (`👋` or `E`) near animals to make them hop with hearts!
- **Dynamic Day / Sunset / Starlight Night Cycle** + **Photo Mode** with instant snapshots.
- **Mobile-First Controls**: Multi-touch virtual joystick, drag-to-orbit camera, Jump/Glide & Wave buttons, haptic feedback on iOS/Android, plus full desktop keyboard + mouse support.

## Quick Start (Web & Local Wi-Fi on iPhone/Android)
```bash
npm install
npm run dev
```
Open the **Network** URL shown by Vite (e.g. `http://192.168.x.x:5173`) on your iPhone or Android phone to play immediately — you can even tap **Share → Add to Home Screen** to play fullscreen!

## Native iOS & Android Builds (Capacitor)
```bash
npm run build
npm run cap:sync
```
- **iOS** (requires Xcode on macOS): `npm run cap:ios`
- **Android** (requires Android Studio / JDK): `npm run cap:android`
