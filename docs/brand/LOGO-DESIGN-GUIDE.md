# Aahsso — Logo Design Guide

A brief for designing the Aahsso logo family with Claude Design. It covers the master logo and one variation for each product (Brocan, Store, Bar & Resto), plus the customer-facing pages and the admin.

**How to use this with Claude Design**
1. Paste **Part A — Brand brief** once, at the start of the project. It is the context every logo must follow.
2. Then paste the prompts in **Part C**, one at a time: master mark first, then each variation.
3. Check every result against **Part D — Review checklist** before keeping it.

---

## Part A — Brand brief

### What Aahsso is
Aahsso is an app that lets small and growing businesses run their stock, sales, team and money from a phone, even offline. It is used by importers, shops, bars and restaurants in Central and West Africa (Cameroon first). They sell in FCFA, take cash and Mobile Money, print receipts on small thermal printers and share them on WhatsApp.

**Promise:** *Buy. Stock. Sell. Know your profit.*

### Name
- Written **aahsso** in the logo, always lowercase. Written **Aahsso** in sentences.
- Say it "AH-so" (/ˈɑːsoʊ/).
- The double "a" at the start is the most distinctive thing in the name. The logo is built on it.

### Who sees the logo
- **Owners and managers:** busy and practical, they want to feel in control of their money.
- **Staff:** cashiers, waiters and storekeepers using a shared phone or tablet.
- **Customers:** they see it on receipts, the QR menu at their table and the online shop.

### Personality
| Is | Is not |
|---|---|
| Simple, calm, confident | Busy, decorative, techy |
| Warm and local | Generic Silicon-Valley blue |
| Trustworthy with money | Flashy, "crypto", gamified |
| Friendly and rounded | Childish or cartoonish |
| Works at 16 px and on a thermal printer | Relies on gradients, shadows or fine detail |

### The idea behind the mark
The mark is a **single-storey lowercase "a"** in a rounded square tile:
- **The bowl (ring)** is the container: stock, the shop, the till. Everything the business holds.
- **The stem** is the ledger line: steady, upright, accountable.
- **The amber dot** at the top right is the coin: profit and money coming in. It is also the "something new" notification dot on a phone.

So the story is: *your business, held together, with money coming in.* Every variation keeps the "a". Only the tile colour and the dot change.

### Current master mark (the starting point; refine it, don't replace it)
```svg
<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">
  <rect width="32" height="32" rx="9" fill="#0D5C63"/>
  <circle cx="14.6" cy="17.4" r="6" fill="none" stroke="#fff" stroke-width="3"/>
  <path d="M20.6 11.2v12.4" stroke="#fff" stroke-width="3" stroke-linecap="round"/>
  <circle cx="24.4" cy="8.2" r="2.6" fill="#E8A33D"/>
</svg>
```
**Wordmark:** "aahsso" in Plus Jakarta Sans Bold, letter-spacing −3%, set right of the mark with a gap of 0.3 × the tile size.

---

## Part B — The system

### B1. Construction (32-unit grid)
| Element | Rule |
|---|---|
| Tile | 32 × 32, corner radius 9 (≈ 28%). A squircle is welcome if it reads the same. |
| Bowl | Ring centred at (14.6, 17.4), radius 6, stroke 3 |
| Stem | x = 20.6, from y 11.2 to 23.6, stroke 3, round caps. It touches the bowl's right edge, so the "a" reads as one letter. |
| Dot | Centre (24.4, 8.2), radius 2.6. It sits in the top-right corner, never touching the stem. |
| Stroke | One weight everywhere (3/32 of the tile). No thin parts. |
| Optical centre | The "a" plus the dot sit visually centred in the tile, not mathematically. |

You may refine the proportions so the "a" looks better (bowl a touch wider, stem slightly taller). Keep the parts and their positions.

### B2. Colour
| Token | Hex | Use |
|---|---|---|
| Aahsso Teal | `#0D5C63` | Master tile, primary buttons |
| Deep Teal | `#0A4A50` | Pressed, dark variants |
| Amber | `#E8A33D` | The dot (the coin), highlights |
| Ink | `#0F1B24` | Text, dark backgrounds, admin tile |
| Paper | `#F6F4EF` | Warm off-white background |
| Teal Soft | `#E3F0EF` | Tints |
| Amber Soft | `#FCF1DF` | Tints |
| White | `#FFFFFF` | The "a" on coloured tiles |

The "a" is always white on a coloured tile. The dot is always amber, except in one-colour versions.

### B3. The family (one for each product, plus the customer pages and the admin)
**Rule:** the same "a", the same grid and the same white letter in every version. A variation changes only:
1. **the tile colour**, and
2. **the dot**, which becomes a small amber symbol for that product. It keeps the same position and footprint (it fits in a circle of radius 2.8).

In the lockup, the product name sits after the wordmark in the same font at Medium weight, in the product colour: **aahsso** brocan.

| Logo | Tile colour | The dot becomes | Why |
|---|---|---|---|
| **Aahsso** (master, platform, website) | Teal `#0D5C63` | Round amber coin | Money coming in |
| **Aahsso Brocan** (Import & Sell) | Ocean Blue `#1E4E8C` | A small shipping container: rounded rectangle with 2 vertical ribs | Buying abroad, containers, freight |
| **Aahsso Store** (shops, boutiques, supermarkets) | Market Green `#1F7A4C` | A price tag with a punched hole | Selling at the till, prices, stock |
| **Aahsso Bar & Resto** (bars, lounges, restaurants) | Aubergine `#4B2A5E` | A wine glass: round bowl and short stem | Tables, drinks, kitchen |
| **QR Menu** (customer page at the table) | White tile, teal "a", thin `#E4E2DB` outline | A tiny QR square: 2 × 2 blocks with a gap | Scan and order |
| **Online Shop** (customer page) | White tile, teal "a", thin outline | A shopping bag | Order online |
| **Admin** (platform back office) | Ink `#0F1B24` | Round amber coin (unchanged) | Same brand, "behind the scenes" |

All product symbols must still read as "the dot" at 24 px: one compact amber shape, no inner detail finer than 1 unit.

### B4. Versions to deliver for each logo
1. **App icon:** tile only, 1024 × 1024. For Android and PWA, also a maskable version with the "a" inside the central 80% safe zone.
2. **Horizontal lockup:** mark + wordmark (+ product name).
3. **Stacked lockup:** mark above the wordmark, for splash screens and the sign-in modal.
4. **Small sizes (16 and 32 px):** stroke thickened to 3.6 units, the dot enlarged to radius 3, product symbols simplified to their silhouette.
5. **One colour, black:** for thermal receipt printers and stamps. The tile becomes a black outline or a solid black tile with the "a" knocked out, and the dot stays as a solid shape.
6. **Reversed:** for dark backgrounds (Ink) and for the Teal background.

### B5. Clear space and minimum size
- Clear space on every side is at least the dot's diameter × 2.
- Minimum size is 16 px for the mark (favicon version) and 96 px wide for the horizontal lockup.

### B6. Don'ts
- No gradients, glows, 3D, drop shadows or outlines on the "a".
- Don't use a double-storey "a", an uppercase "A", or the letter in any other font.
- Don't move the dot to another corner or let it touch the stem.
- Don't rotate, stretch or skew the mark, or put it on busy photos without a tile.
- Don't add extra symbols (maps, flags, coins with currency signs, arrows, charts).
- Don't change the master teal or the amber.

---

## Part C — Prompts for Claude Design

### C1. Master mark
> Using the Aahsso brand brief, refine the Aahsso master logo. Keep the concept: a white single-storey lowercase "a" (a ring for the bowl and a straight stem touching its right edge) inside a rounded-square tile in teal #0D5C63, with an amber #E8A33D dot in the top-right corner. One stroke weight, no gradients or shadows, flat vector. Improve the optical balance so the "a" feels confident and friendly, and make sure it reads clearly at 16 px. Show it as an app icon (1024 px), at 32 px and 16 px, in a horizontal lockup with the lowercase wordmark "aahsso" in Plus Jakarta Sans Bold (−3% tracking), in a stacked lockup, in one-colour black, and reversed on #0F1B24. Background: #F6F4EF.

### C2. Family overview (do this right after C1 is approved)
> Using the approved Aahsso master mark, create the logo family on one board. Keep the same white "a", grid, tile shape and stroke in every version. Change only the tile colour and turn the amber dot into a small amber symbol for each product, in the same position and size as the dot:
> – Aahsso Brocan: tile #1E4E8C, dot = a small shipping container (rounded rectangle, 2 ribs)
> – Aahsso Store: tile #1F7A4C, dot = a price tag with a hole
> – Aahsso Bar & Resto: tile #4B2A5E, dot = a wine glass (round bowl, short stem)
> – QR Menu: white tile with a thin #E4E2DB outline, teal "a", dot = a tiny QR square
> – Online Shop: white tile, thin outline, teal "a", dot = a shopping bag
> – Admin: tile #0F1B24, amber round dot
> Show each as an app icon and a horizontal lockup: "aahsso" in Plus Jakarta Sans Bold followed by the product name in Medium, in the product colour. They must look like one family at a glance.

### C3. One product at a time (repeat for each)
> Take the [Aahsso Bar & Resto] logo from the family board and produce its full set: 1024 px app icon, maskable icon (the "a" inside the central 80%), 32 px and 16 px versions (stroke thickened to 3.6/32, the symbol simplified to a silhouette), horizontal and stacked lockups, one-colour black for thermal receipt printing, and reversed on #0F1B24. Keep it identical in construction to the master mark.

### C4. In context (to check it resonates)
> Place the Aahsso logos in real situations: a phone home screen with the app icon among others; the top of the sign-in modal (stacked lockup on white); a printed 58 mm thermal receipt (one-colour black, small); a WhatsApp chat header (round crop of the app icon); a QR menu table card in a bar; a shop's window sticker. Use the brand colours and the warm off-white #F6F4EF background.

---

## Part D — Review checklist
- [ ] Do you read "a" in under a second, at 16 px?
- [ ] Is the amber dot or symbol still visible and distinct at 24 px?
- [ ] Does it work in pure black on a thermal receipt?
- [ ] Does the round WhatsApp crop of the app icon still show the whole "a"?
- [ ] Do all the product logos look like one family next to each other, and can you tell them apart?
- [ ] Does the "a" share one stroke weight with no thin parts, and are the gradients and shadows gone?
- [ ] Is the teal exactly #0D5C63 and the amber exactly #E8A33D?
- [ ] Does it feel warm and trustworthy rather than techy or playful?

## Files to export (naming)
`aahsso-[product]-[version]-[colour].svg` (and `.png` at 1024, 512, 192, 32 and 16 px)
- products: `master`, `brocan`, `store`, `resto`, `menu`, `shop`, `admin`
- versions: `icon`, `maskable`, `horizontal`, `stacked`, `small`
- colours: `color`, `black`, `reversed`

Example: `aahsso-resto-horizontal-color.svg`, `aahsso-master-icon-black.png`

Send the SVGs back and they can go straight into the app: the home-screen icon, the favicon, the sign-in modal, receipts, the QR menu and the online shop.
