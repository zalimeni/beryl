# Install on an iPhone

You can add Beryl to your iPhone Home Screen. It then opens like an app, with no browser bars.

Issue: #82.

## Add it to the Home Screen

1. Open Beryl in Safari. Use the address your household uses. Sign in.
2. Tap the Share button.
3. Scroll down and tap **Add to Home Screen**.
4. Check the name says "Beryl". Tap **Add**.

The Beryl icon appears on your Home Screen. For now it is a plain letter B. A real logo will replace it later.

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

## What is not included

- There is no offline mode. Beryl needs a connection.
- Beryl does not appear in the Share sheet by itself. iOS does not allow this for Home Screen web apps. Use the Shortcut above.
