# Install on an iPhone

You can add Beryl to your iPhone Home Screen. It then opens like an app, with no browser bars.

Issue: #82.

## Add it to the Home Screen

1. Open Beryl in Safari. Use the address your household uses. Sign in.
2. Tap the Share button.
3. Scroll down and tap **Add to Home Screen**.
4. Check the name says "Beryl". Tap **Add**.

The Beryl icon appears on your Home Screen. It is the cook with her rolling pin.

An installed app keeps the icon it had when you added it. If the logo changes, the old icon stays. To see the new one, remove the app from the Home Screen and add it again with the steps above. Reloading the page is not enough.

## Sign in again in the Home Screen app

The Home Screen app keeps its own sign-in. It does not share it with Safari. The first time you open it, sign in again. After that, it stays signed in.

Safari and the Home Screen app also keep their own appearance choice. Set it once in each.

## Send a recipe link from Safari

You can build a Shortcut that sends a recipe link to Beryl from the Share sheet.

The Shortcut opens Safari. iOS cannot send a shared link into a Home Screen app, so Safari opens the Import page with the link filled in. You then press **Read recipe**. Beryl reads nothing until you press the button.

Make the Shortcut like this. Use the Shortcuts app.

1. Create a new Shortcut. Turn on **Show in Share Sheet**.
2. Set it to receive **URLs** from the Share Sheet.
3. Add the action **URL Encode**. Give it the **Shortcut Input**. Choose **Encode**.
4. Add the action **Text**. Type `https://<your-beryl-address>/import?url=` and then add the **URL Encoded Text** variable right after it.
5. Add the action **Open URLs**. Give it the text from the step before.

Use your own household address in place of `<your-beryl-address>`. Never share it outside the household.

To use it, open a recipe page in Safari. Tap Share, then tap your Shortcut. Safari opens Beryl on the Import page. Check the address. Press **Read recipe**.

If Safari asks you to sign in, sign in. You will land on the Import page with the link still filled in.

## See new recipes in the Home Screen app

You may add a recipe in Safari while the Home Screen app is open in the background. When you come back to the Home Screen app, it shows the new recipe. It checks for changes when you return, at most once every 30 seconds. It does not check while you are editing a recipe or a setting, so it never loses what you typed. If something looks old, close the app and open it again.

## Change the icon

The icons are built from the logo files in `apps/web/public/` when the site is built. You do not edit the icons by hand.

- `logo-icon.png` or `logo-icon.svg`: the Home Screen icon, the maskable icon, and the Apple icon. It is the badge on the cream colour, 512px or more, with the picture inside the central 80 percent and no transparent pixel.
- `logo-mark.png` or `logo-mark.svg`: the small mark. It is the browser tab icon, and the Home Screen icon when there is no `logo-icon.*`. Make it square, with the picture filling the square, such as a head in a circle. It must read at 24px. Use a transparent background.
- `logo.png` or `logo.svg`: the full badge, for the sign-in pages. Make it square, 512px or more, with a transparent background.

If there is no `logo-mark.*`, the icons use `logo.*`. If there is no logo file at all, the icons are a plain letter B. The icons sit on the cream colour of the page, except the maskable one, which sits on the aqua colour with a margin so a phone can crop it. The iPhone icon has no transparency, because iOS would fill it with black. A PNG mark of 256px is enlarged for the 512px icon and looks a little soft. Use an SVG, or a 512px mark, for a sharper one.

After you change a logo file and deploy, add Beryl to the Home Screen again to see it.

## What is not included

- There is no offline mode. Beryl needs a connection.
- Beryl does not appear in the Share sheet by itself. iOS does not allow this for Home Screen web apps. Use the Shortcut above.
