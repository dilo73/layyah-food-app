# Layyah Food Delivery — Google Play listing draft

## App identity
- App name: Layyah Food Delivery
- Package name: com.layyah.fooddelivery
- Category: Food & Drink
- Developer contact email: umairdasti53@gmail.com
- Support phone/WhatsApp: 03706508036
- Privacy policy URL: https://dilo73.github.io/layyah-food-app/privacy/

## Short description (80 chars max)
Order food, groceries, medicine and sweets from Layyah shops — delivered fast.

## Full description
Layyah Food Delivery brings Layyah's own restaurants, grocery stores,
pharmacies and sweets shops to your phone.

- Browse shops near you — nearest first, with distance and delivery time
  calculated from your location
- Order food, groceries, medicine and sweets with Cash on Delivery,
  Easypaisa or JazzCash
- Track your order live on the map and see your rider coming
- Rate shops and riders, save favourite shops and addresses
- Shops can register, manage their menu and offers, and receive orders
- Riders can apply, accept deliveries and track their earnings

Made for Layyah City, Chowk Azam, Fateh Pur, Karor Lal Esan, Chaubara
and Jaman Shah.

## Release checklist (owner steps)
1. Create a Google Play developer account ($25 one-time): play.google.com/console
2. Create the app "Layyah Food Delivery" (package com.layyah.fooddelivery)
3. Upload the AAB build produced by CI (parent adds the AAB workflow step)
4. Add listing text above, screenshots (home, shop menu, live tracking,
   admin panel), app icon and feature graphic
5. Complete Data safety form: collects phone number, name, delivery
   address, order history and (for riders) CNIC/bike photos — used only
   to run deliveries; data is not sold
6. Add the privacy policy URL above and submit for review

## Notes
- Real SMS OTP (Firebase Phone Auth) must be enabled before public
  launch so demo-mode login never reaches the public.
- Version: 1.2.0, versionCode 2 (app.config.js).
