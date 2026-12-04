# Sign In / Sign Up — Layout Specification

A portable description of the staff authentication screens in `erp-app`, written so the
same visual system can be applied to any other login. Every number here is taken from
the source (`erp-app/src/app/(auth)/*.tsx`, `src/components/ui/*`, `src/theme/tokens.ts`).

Deliberately excluded: the wording of field labels and placeholders. Everything is
measured in density-independent pixels; on a 3× device multiply by 3 for physical pixels.

---

## 1. Design tokens used by these screens

### 1.1 Colour

| Token | Value | Used for |
|---|---|---|
| `green500` | `#118E45` | primary button fill, focus border, link text |
| `green700` | `#1A5E2F` | page background (whole screen), secondary button text |
| `surface` | `#FFFFFF` | card fill, input fill, primary button text |
| `text` | `#16221A` | headings, input text |
| `textMuted` | `#5F6F65` | field labels, hint line, caption copy |
| `placeholder` | `#9AA79F` | input placeholder text |
| `border` | `#DDE5DF` | input border (idle), secondary button border |
| `disabledBg` | `#E3E8E4` | disabled input fill, disabled button fill+border |
| `disabledText` | `#9AA79F` | disabled input text |
| `error` | `#D32F2F` | invalid border, error text |
| `errorBg` | `#FDECEC` | error message panel fill |
| `warningBg` | `#FFF4D6` | dev-only code panel fill |
| `whiteTextMuted` | `rgba(255,255,255,0.85)` | subtitle text on the green background |

There is no gradient, image, or texture: the whole screen is a flat `#1A5E2F` fill.

### 1.2 Spacing scale (px)

`4, 8, 12, 16, 20, 24, 32, 40, 48, 64` — referenced below as `space1 … space16`.
Only `4, 8, 12, 16, 20, 24, 40` are actually used on these screens.

### 1.3 Radii (px)

| Token | Value | Used for |
|---|---|---|
| `radius.input` | `12` | inputs, error panel, dev panel |
| `radius.button` | `14` | every button |
| `radius.card` | `20` | the white card |

### 1.4 Type scale

| Token | Family | Size / line | Colour | Used for |
|---|---|---|---|---|
| `h1` | Poppins **700** | 26 / 34 | `#FFFFFF` | screen title above the card |
| `h2` | Poppins **600** | 20 / 28 | `#16221A` | card title |
| `caption` | Inter **500** | 12 / 16 | `#5F6F65` | field labels, hint line, error text, footer links |
| `button` | Inter **600** | 16 / 20 | per variant | button label |
| input text | Inter **400** | 15 (no explicit line height) | `#16221A` | text inside a field |

Footer links are the one place that departs from `caption`: **13.2 / 18**
(= `caption` × 1.10), see §5.

### 1.5 Elevation

The white card is the only elevated surface:

- iOS: `shadowColor #1A5E2F`, `shadowOffset {0, 4}`, `shadowOpacity 0.08`, `shadowRadius 16`
- Android: `elevation 3`, `shadowColor #1A5E2F`
- Web: `box-shadow 0 4px 16px #1A5E2F`

No border on the card — separation comes from the shadow alone.

---

## 2. Screen skeleton

```
┌──────────────────────────────────────────┐  ← full-bleed #1A5E2F
│            (safe area inset)             │
│                                          │
│              [ logo 56 ]                 │  ← brand block, gap 8
│            Screen title (h1)             │
│           Subtitle (caption)             │
│                                          │  ← gap 24 to the card
│        ┌────────────────────────┐        │
│        │  card  r20  p20  g16   │        │
│        │  card title (h2)       │        │
│        │  hint line (caption)   │        │
│        │  [ field ]             │        │
│        │  [ field ]             │        │
│        │  [ primary button ]    │        │
│        │  footer links          │        │
│        └────────────────────────┘        │
│                                          │
└──────────────────────────────────────────┘
```

Concretely, top to bottom:

1. `SafeAreaView` — `flex: 1`, background `#1A5E2F`. Honours the device safe areas.
2. `KeyboardAvoidingView` — `flex: 1`, `behavior="padding"` on iOS only (Android relies
   on `adjustResize`; the prop is left `undefined` there).
3. `ScrollView`
   - `contentContainerStyle`: `flexGrow: 1`, `justifyContent: 'center'`,
     `padding: 20` (all sides), `gap: 24`
   - `keyboardShouldPersistTaps="handled"` so a button tap works while the keyboard is up.
   - Because of `flexGrow: 1` + `center`, on a tall screen the block is vertically centred;
     on a short screen or with the keyboard open it scrolls instead of clipping.
4. Brand block (`View`): `alignItems: 'center'`, `gap: 8`, containing
   - logo `Image` 56 × 56, `resizeMode: 'contain'`
   - title, `h1`
   - subtitle, `caption` in `rgba(255,255,255,0.85)`
5. Card (`View`): background `#FFFFFF`, `borderRadius: 20`, `padding: 20`,
   `gap: 16`, plus the elevation from §1.5.
6. Inside the card (`gap: 16` between every child):
   - card title, `h2`
   - hint line, `caption`, pulled up under the title with `marginTop: -12`
     (the negative margin cancels most of the 16 gap, so hint sits ~4 px under the
     title while the next field keeps the full 16)
   - fields, each a self-contained block (§3)
   - error panel, when present (§4)
   - primary button (§4)
   - footer links (§5)

Field-to-field spacing is therefore **16**, title-to-hint **~4**, hint-to-first-field **16**,
last-field-to-button **16**.

---

## 3. Field block

One field is a vertical `View` with `gap: 8`:

| Part | Spec |
|---|---|
| Label | `caption` (Inter 500, 12/16, `#5F6F65`) — top of the block |
| Input box | `minHeight: 52`, `borderRadius: 12`, `borderWidth: 1`, `border #DDE5DF`, `background #FFFFFF`, `paddingHorizontal: 16`, text Inter 400 **15**, colour `#16221A` |
| Placeholder | `#9AA79F` |
| Focused | border colour animates to `#118E45` (no glow, no thickness change) |
| Invalid | border `#D32F2F` |
| Disabled | fill `#E3E8E4`, text `#9AA79F` |
| Inline error | below the input, `caption` in `#D32F2F`, 8 above |
| Trailing accessory (e.g. show/hide) | absolutely positioned `right: 8`, full input height, vertically centred; the input gets `paddingRight: 40` so text never runs under it |

Inputs are full width of the card's content box (card width − 40 padding).

Secure fields use `secureTextEntry` with a text-only trailing toggle
(caption, `#5F6F65`) inside a `Pressable` with `hitSlop: 8`.

---

## 4. Buttons and error panel

### Primary button

| Property | Value |
|---|---|
| Height | `minHeight: 52` |
| Width | full width of the card's content box |
| Radius | `14` |
| Fill | `#118E45` |
| Label | Inter 600, 16/20, `#FFFFFF` |
| Horizontal padding | `20` |
| Layout | row, centred (so an icon can sit beside the label) |
| Pressed | `opacity: 0.85` |
| Loading | label replaced by a centred `ActivityIndicator` in `#FFFFFF`; button stays 52 high |
| Disabled | fill and border both `#E3E8E4` |

### Secondary button (used for "resend")

Same 52 / 14 geometry; fill `#FFFFFF`, `borderWidth: 1` `#DDE5DF`,
label Inter 600 16/20 in `#1A5E2F`; spinner (when loading) is `#118E45`.
Disabled state is the same `#E3E8E4` fill.

### Ghost button (used for "back / start over")

Same geometry, fully transparent background, label uses the secondary colour.
Reads as a text action while keeping the 52 px touch target.

### Error panel

Shown only when a request fails, directly above the primary button:

- fill `#FDECEC`, radius `12`, padding `12`
- text `caption` (12/16) in `#D32F2F`, wraps normally
- `accessibilityRole="alert"` so screen readers announce it

---

## 5. Footer links (the one unusual piece)

The footer is a single row under the button with two independent text links:

```
  paddingTop 4
  ┌───────────────────────────────────────────┐
  │                    [link A]   ← centred    │  min row height 18
  │                          [link B] ← right  │  (absolute, top 0)
  └───────────────────────────────────────────┘
```

| Property | Link A (centred) | Link B (right) |
|---|---|---|
| Position | in flow, `textAlign: 'center'` | `position: 'absolute'`, `right: 0`, `top: 0` |
| Font | Inter 500, **13.2 / 18** | Inter 500, **13.2 / 18** |
| Colour | `#118E45` | `#118E45` |
| Decoration | underline | underline |
| Extra | `marginTop: 36` (sits two 18 px lines below the row's first line) | — |

Row: `paddingTop: 4`, `minHeight: 18`, `justifyContent: 'center'`.
Because Link B is absolute, Link A stays optically centred on the card regardless of how
wide Link B is. Both are `Text` with an `onPress` (so the underline hugs the glyphs, not a
full-width block), and each has a 48 px tall hit area in practice because it sits inside
the card's tappable flow.

---

## 6. Screen-specific composition

### 6.1 Sign in

Card children in order: title, hint, email field, password field (with trailing toggle),
error panel, primary button, footer row (Link A = create account, Link B = forgot password).

Behaviour notes that affect layout:

- The error panel and the footer persist at their slots whether or not they render, so
  nothing jumps when an error appears (the card grows downward, staying centred).
- The button label swaps between two strings while submitting; both fit one line at 16 px
  within the card width, so the button height never changes.

### 6.2 Sign up

Same shell and card metrics; five fields stacked at 16 px intervals:

access code → full name → work email → phone → password, then error panel, primary button,
ghost "back" button.

- Access-code field: `autoCapitalize: 'characters'`, so typed letters render uppercase.
- Phone field: `keyboardType: 'phone-pad'`.
- Password field: `secureTextEntry`, no trailing toggle on this screen.
- The ghost button is the last child, so the card is taller than the sign-in card; the
  shell is identical, so both screens feel like the same design.

### 6.3 One-time-code step (same system, for reference)

- Single field, `keyboardType: 'number-pad'`, `maxLength` equal to the code length (6).
- Placeholder is the bullet character repeated to the code length (`••••••`).
- Input handler strips non-digits and truncates to the code length.
- Below the button: a dev-only note panel — fill `#FFF4D6`, radius `12`, padding `12`,
  `caption` text in `#5F6F65` — rendered only when the server echoes a code.
- Footer row carries "resend" (secondary button above it) and "start over" (ghost button).

---

## 7. Accessibility and interaction details

- Every field's visible label doubles as the input's `accessibilityLabel`.
- Buttons expose `accessibilityRole="button"` and
  `accessibilityState={{ disabled, busy }}`.
- The show/hide toggle is `accessibilityRole="button"` with an action label and
  `hitSlop: 8`.
- Error panels use `accessibilityRole="alert"`.
- Minimum touch targets: 52 (fields, buttons) and 48 (icon toggles via hitSlop).
- Focus is shown by border colour only — no size or layout change, so nothing shifts.
- Autofill hints are set per field (`email`, `password`, `off` for codes) and text fields
  disable `autoCorrect`.
- The form never disables the whole card while submitting; only the button shows a spinner.

---

## 8. Quick rebuild checklist

1. Full-screen background `#1A5E2F`, safe-area aware, content scrollable and centred.
2. 20 px page padding, 24 px gap between the brand block and the card.
3. Brand block: 56 px mark, 26/34 Poppins 700 white title, 12/16 Inter 500 subtitle at 85 % white, 8 px gaps.
4. White card: radius 20, padding 20, 16 px gaps, soft green shadow, no border.
5. Card title 20/28 Poppins 600 `#16221A`; hint 12/16 Inter 500 `#5F6F65` sitting ~4 px below it.
6. Fields: 12 px label-to-box gap, 52 px box, radius 12, 1 px `#DDE5DF` border, 16 px side padding, 15 px Inter 400 text, `#118E45` focus border.
7. Primary button: 52 px, radius 14, `#118E45`, 16 px Inter 600 white label, 0.85 press opacity, spinner while busy.
8. Errors: `#FDECEC` panel, radius 12, padding 12, 12/16 text in `#D32F2F`, above the button.
9. Footer: one row, centred link + right-aligned absolute link, both 13.2/18 Inter 500 `#118E45` underlined, centred link pushed 36 px down.
