# Signed-in pages: labeled screenshots and UI inventory

Captured from https://patar-resort.pages.dev on 2026-11-29. This file covers the **guest area** (signed in as a guest account). The admin console and the staff portal are **not included**: they need staff and admin sign-ins, and capturing them was skipped.

Every button, link, field, dropdown, checkbox, form and open window is outlined and numbered on its screenshot, and the table under each page says what each number is. Colors are the same as in the [public pages](README.md): button = blue, link = green, field = amber, dropdown = dark amber, checkbox = purple, tab = teal, form = grey dashed, window = red dashed.

How the screenshots were made:

- **Nothing was saved, sent or deleted.** Forms and windows were opened and closed again. The booking page was filled in as far as the reservation form and stopped before "Review reservation".
- **Personal data is blurred.** Names, emails, phone numbers and anything already typed into a field are blurred in the screenshots and left out of the tables. The resort's own phone number is not blurred because it is public.
- **Repeated controls are listed once.** The header, footer and chat button are the same on every guest page and are numbered 1 to 6 and at the end. They are described in the first table.
- **Size.** Desktop pages are 1440 px wide, shown at about 55% size. Phone pages are 390 px wide.
- **Tool.** [label-in-page.js](tools/label-in-page.js) draws the numbers and the blur on the live page.

## Summary

| # | Page | Address | What it shows |
|---|---|---|---|
| 21 | [21-guest-my-stays](#21-guest-my-stays) | `/client` | Guest dashboard: stay counts, booked rooms, arrival details |
| 22 | [22-guest-profile](#22-guest-profile) | `/client/profile` | Profile: personal info, address, emergency contact, payment methods |
| 23 | [23-guest-profile-edit-personal-info](#23-guest-profile-edit-personal-info) | `/client/profile` | Edit form for name and mobile number |
| 24 | [24-guest-profile-add-address](#24-guest-profile-add-address) | `/client/profile` | Home address form |
| 25 | [25-guest-profile-add-emergency-contact](#25-guest-profile-add-emergency-contact) | `/client/profile` | Emergency contact form |
| 26 | [26-guest-profile-add-payment-gcash](#26-guest-profile-add-payment-gcash) | `/client/profile` | Add a payment method window, GCash tab |
| 27 | [27-guest-profile-add-payment-card](#27-guest-profile-add-payment-card) | `/client/profile` | Same window, Card tab |
| 28 | [28-guest-profile-preferences-security](#28-guest-profile-preferences-security) | `/client/profile` | Preferences switches, special requests, password form |
| 29 | [29-guest-help](#29-guest-help) | `/client/help` | Help: chat, quick questions, FAQ filters |
| 30 | [30-guest-help-lower](#30-guest-help-lower) | `/client/help` | FAQ list, ticket steps, resort summary |
| 31 | [31-guest-book-top](#31-guest-book-top) | `/client/book` | Booking page: room choice and price summary |
| 32 | [32-guest-book-calendar](#32-guest-book-calendar) | `/client/book` | Date calendar with quick picks |
| 33 | [33-guest-book-lower](#33-guest-book-lower) | `/client/book` | Map, nearby places, policy links |
| 34 | [34-guest-book-room-and-dates-chosen](#34-guest-book-room-and-dates-chosen) | `/client/book` | Room and dates picked, price lines and downpayment |
| 35 | [35-guest-book-reservation-form](#35-guest-book-reservation-form) | `/client/book` | Reservation form window |
| 36 | [36-guest-account-menu](#36-guest-account-menu) | any guest page | Account menu |
| 37 | [37-guest-legacy-portal](#37-guest-legacy-portal) | `/client/legacy` | Previous resident portal |
| 38 | [38-guest-legacy-dispute-window](#38-guest-legacy-dispute-window) | `/client/legacy` | "Submit Issue for Recovery" window |
| 39 | [39-guest-legacy-bookings](#39-guest-legacy-bookings) | `/client/legacy/bookings` | Previous portal reservation list |
| 40 | [40-mobile-guest-my-stays](#40-mobile-guest-my-stays) | `/client` | Phone view of the dashboard |
| 41 | [41-mobile-guest-profile](#41-mobile-guest-profile) | `/client/profile` | Phone view of the profile |

## Findings

1. **The payment dropdown in the reservation window is invisible.** "How you'll pay at the resort" had white text on a white box, so a guest could not see whether GCash, Maya or a card was chosen, and the list of options was also white on white. The fix is one class in `MobileResortApp.tsx` (dark text on the white box). It is in the code but not live until the site is deployed.
2. **The previous resident portal is still reachable and says different things.** `/client/legacy` has its own header with words like "Guest Manifest Profile" and "Concierge & Orders", edits the same name and phone details as the new profile page, and its fields are named only by their placeholder text. In its "Submit Issue for Recovery" window the intro sentence and the CANCEL label are pale on a light background and hard to read.
3. **A guest with no booking cannot file a ticket.** The "File a ticket" card on the help page shows only a Book a stay button until the account has a booking. A guest whose online booking failed has to call or use the chat. Decide if that is what you want.
4. **No unlabeled buttons or links** were found on the guest pages. The fields in the new pages have visible labels.

## 21-guest-my-stays

**Address:** `/client` · **Signed in as:** a guest account · **View:** desktop 1440 px wide, shown at reduced size

![21-guest-my-stays](screenshots/21-guest-my-stays.jpg)

Numbers 1 to 6 are the guest header and 16 to 18 the footer and chat button. They are the same on every guest page and are listed once here.

| # | Type | Label | Goes to / state |
|---|---|---|---|
| 1 | link | Rock View Beach Resort home | `/` |
| 2 | link | My stays | `/client` |
| 3 | link | Profile | `/client/profile` |
| 4 | link | Help | `/client/help` |
| 5 | link | Book a stay | `/client/book#reserve` |
| 6 | button | Account menu (initials and name) |  |
| 7 | tab | Upcoming |  |
| 8 | tab | Completed |  |
| 9 | tab | Cancelled |  |
| 10 | tab | All stays |  |
| 11 | link | Book a room | `/#reserve` |
| 12 | link | Get directions | Google Maps |
| 13 | link | Call the resort | `tel:` front desk |
| 14 | link | Profile & payment methods | `/client/profile` |
| 15 | link | Help & support | `/client/help` |
| 16 | link | Front desk (phone) | `tel:` front desk |
| 17 | link | Resort website | `/` |
| 18 | button | Open 24/7 Resort Concierge Chat |  |

## 22-guest-profile

**Address:** `/client/profile` · **View:** desktop 1440 px wide, top of page

![22-guest-profile](screenshots/22-guest-profile.jpg)

Numbers 1 to 6 are the shared guest header. The name, email and avatar are blurred in every screenshot.

| # | Type | Label | Goes to / state |
|---|---|---|---|
| 7 | link | Personal info | `#gp-personal` |
| 8 | link | Home address | `#gp-address` |
| 9 | link | Emergency contact | `#gp-emergency` |
| 10 | link | Payment methods | `#gp-payments` |
| 11 | link | Preferences | `#gp-preferences` |
| 12 | link | Sign-in & security | `#gp-security` |
| 13 | link | Add name and mobile number (profile progress) | `#gp-personal` |
| 14 | link | Add home address (profile progress) | `#gp-address` |
| 15 | link | Add emergency contact (profile progress) | `#gp-emergency` |
| 16 | link | Add payment method (profile progress) | `#gp-payments` |
| 17 | button | Edit (Personal info) |  |
| 18 | button | Add (Home address) |  |
| 19 | button | Add (Emergency contact) |  |
| 20 | button | Add (Payment methods) |  |
| 21 | button | Add GCash, Maya, or a card |  |

## 23-guest-profile-edit-personal-info

**Address:** `/client/profile` · **State:** the Edit button on Personal info is pressed (nothing saved)

![23-guest-profile-edit-personal-info](screenshots/23-guest-profile-edit-personal-info.jpg)

The form opens in place. The filled-in values are blurred in the screenshot.

| # | Type | Label | Goes to / state |
|---|---|---|---|
| 17 | form | Personal info form |  |
| 18 | field | First name |  |
| 19 | field | Last name |  |
| 20 | field | Email (sign-in email, the card says to contact the front desk to change it) |  |
| 21 | field | Mobile number | placeholder shows the 09 format |
| 22 | button | Cancel |  |
| 23 | button | Save changes |  |

## 24-guest-profile-add-address

**Address:** `/client/profile` · **State:** Add on Home address is pressed (nothing saved)

![24-guest-profile-add-address](screenshots/24-guest-profile-add-address.jpg)

| # | Type | Label | Goes to / state |
|---|---|---|---|
| 18 | form | Home address form |  |
| 19 | field | Street address |  |
| 20 | field | City / municipality |  |
| 21 | field | Province |  |
| 22 | field | ZIP code |  |
| 23 | field | Country | filled in with Philippines |
| 24 | button | Cancel |  |
| 25 | button | Save changes |  |

## 25-guest-profile-add-emergency-contact

**Address:** `/client/profile` · **State:** Add on Emergency contact is pressed (nothing saved). Numbers on this screenshot label only the form.

![25-guest-profile-add-emergency-contact](screenshots/25-guest-profile-add-emergency-contact.jpg)

| # | Type | Label | Goes to / state |
|---|---|---|---|
| 1 | form | Emergency contact form |  |
| 2 | field | Full name |  |
| 3 | dropdown | Relationship | starts on "Select..." |
| 4 | field | Mobile number | hint: 11 digits starting with 09 |
| 5 | button | Cancel |  |
| 6 | button | Save changes |  |

## 26-guest-profile-add-payment-gcash

**Address:** `/client/profile` · **State:** the Add a payment method window is open on GCash (nothing saved). Numbers label only the window.

![26-guest-profile-add-payment-gcash](screenshots/26-guest-profile-add-payment-gcash.jpg)

| # | Type | Label | Goes to / state |
|---|---|---|---|
| 1 | button | Close (x) |  |
| 2 | form | Add a payment method form |  |
| 3 | button | GCash | selected |
| 4 | button | Maya |  |
| 5 | button | Card |  |
| 6 | field | Account name | filled in from the profile |
| 7 | field | GCash mobile number | only the last 4 digits are kept |
| 8 | checkbox | Use as my default payment method | ticked |
| 9 | button | Save payment method |  |

## 27-guest-profile-add-payment-card

**Address:** `/client/profile` · **State:** the same window on the Card tab (nothing saved)

![27-guest-profile-add-payment-card](screenshots/27-guest-profile-add-payment-card.jpg)

| # | Type | Label | Goes to / state |
|---|---|---|---|
| 1 | button | Close (x) |  |
| 2 | form | Add a payment method form |  |
| 3 | button | GCash |  |
| 4 | button | Maya |  |
| 5 | button | Card | selected |
| 6 | field | Name on card | filled in from the profile |
| 7 | field | Card number | only the brand and last 4 digits are kept; there is no CVV field |
| 8 | field | Expiry | MM/YY |
| 9 | checkbox | Use as my default payment method | ticked |
| 10 | button | Save payment method |  |

## 28-guest-profile-preferences-security

**Address:** `/client/profile` · **View:** the same page scrolled to the bottom. Numbers 1 to 21 match the first profile screenshot (22).

![28-guest-profile-preferences-security](screenshots/28-guest-profile-preferences-security.jpg)

Numbers 32 to 34 are the footer and chat button. The sign-in email under the "Sign-in & security" title is blurred.

| # | Type | Label | Goes to / state |
|---|---|---|---|
| 22 | checkbox | Booking updates by SMS (switch) |  |
| 23 | checkbox | Booking updates by email (switch) |  |
| 24 | checkbox | Offers and seasonal rates (switch) |  |
| 25 | field | Special requests |  |
| 26 | button | Save requests | disabled until the text changes |
| 27 | form | Sign-in & security form |  |
| 28 | field | New password |  |
| 29 | field | Confirm new password |  |
| 30 | button | Sign out of this device |  |
| 31 | button | Update password | disabled until both fields are filled |

## 29-guest-help

**Address:** `/client/help` · **View:** desktop 1440 px wide, top of page

![29-guest-help](screenshots/29-guest-help.jpg)

Numbers 1 to 6 are the shared guest header. The greeting and the chat's welcome message are blurred because they contain the guest's name. The page is 2,487 px tall; the part below the first screen is in the next screenshot.

| # | Type | Label | Goes to / state |
|---|---|---|---|
| 7 | field | Search help topics |  |
| 8 | button | Talk to a person |  |
| 9 | button | Room rates (quick question) |  |
| 10 | button | Check-in time (quick question) |  |
| 11 | button | How to cancel (quick question) |  |
| 12 | button | My booking (quick question) |  |
| 13 | form | Ask Rock View chat form |  |
| 14 | field | Ask a question | placeholder "Ask about rooms, rates, check-in, your booking..." |
| 15 | button | Send | disabled until text is typed |
| 16 | link | Call the front desk | `tel:` front desk |
| 17 | link | Send a text (SMS the front desk) | `sms:` front desk |
| 18 | link | Email the resort | `mailto:` with the subject "Rock View guest question" |
| 19 | link | Get directions | Google Maps |
| 20 | button | All (FAQ filter) |  |
| 21 | button | Booking & rooms (FAQ filter) |  |
| 22 | button | Changes & cancellation (FAQ filter) |  |
| 23 | button | Arrival (FAQ filter) |  |
| 24 | button | Payments (FAQ filter) |  |
| 25 | button | During your stay (FAQ filter) |  |
| 26 | button | Tickets (FAQ filter) |  |
| 27 to 44 | button | 18 FAQ questions that open to show the answer (3 booking, 2 changes, 3 arrival, 2 payments, 2 during your stay, 6 tickets) |  |
| 45 | button | Book a stay (inside the "File a ticket" card) | shown instead of the ticket form because this account has no booking |
| 46 | link | View my stays | `/client` |

## 30-guest-help-lower

**Address:** `/client/help` · **View:** the same page scrolled to the bottom (numbers match the table above)

![30-guest-help-lower](screenshots/30-guest-help-lower.jpg)

The FAQ list ends with the six ticket questions. To the right, the "File a ticket" card explains the ticket steps (Open, In progress, Resolved, Closed) and the 5-open-tickets limit, and "Rock View at a glance" repeats check-in times, the cancellation rule, Wi-Fi and the address. Number 46 is "View my stays".

## 31-guest-book-top

**Address:** `/client/book#reserve` · **View:** desktop 1440 px wide, top of the booking page (the page is 4,010 px tall)

![31-guest-book-top](screenshots/31-guest-book-top.jpg)

Numbers 1 to 6 are the shared guest header. Nothing is booked from this page until the guest presses Reserve, fills in the form and confirms on the review screen.

| # | Type | Label | Goes to / state |
|---|---|---|---|
| 7 | switch | Auto-match | off |
| 8 | switch | Book more than one room | off: the guest can pick one room |
| 9 | dropdown | Category (All Units, Rooms, Cottages) |  |
| 10 | button | Show previous rooms (arrow) |  |
| 11 | button | Show more rooms (arrow) |  |
| 12 to 16 | card | Room 1 to Room 5, each with price per night and Best match or Available | each card is a pick/unpick checkbox |
| 17 to 21 | card | Cottage 1 to Cottage 5, each with price per night and Available or Booked on your dates |  |
| 59 | button | Check-in date | N/A until a date is picked |
| 60 | button | Check-out date | N/A until a date is picked |
| 61 | button | Guests (1 guest, opens the guest counters) |  |
| 62 | button | Choose a room first | becomes Reserve once a room and dates are picked |

## 32-guest-book-calendar

**Address:** `/client/book#reserve` · **View:** the same page scrolled to "Select stay dates"

![32-guest-book-calendar](screenshots/32-guest-book-calendar.jpg)

| # | Type | Label | Goes to / state |
|---|---|---|---|
| 22 | button | Next Open Weekend | picks the next free weekend |
| 23 | button | 3-Night Stay | quick pick |
| 24 | button | 5-Night Retreat | quick pick |
| 25 | dropdown | Jump to month |  |
| 26 | button | Clear dates |  |
| 27 | button | Previous month |  |
| 28 | button | Next month |  |
| 29 to 58 | button | The 30 day cells of the month, each showing the nightly price (for example 3.5k) | days before today are disabled |

The legend under the calendar explains the colors: Available, Selected IN/OUT, In-Stay Range, Your Booked Stay, some picked rooms booked, all picked rooms booked, room booked, room available. Below the calendar is the room summary card: Room x nights, Total Stay Amount, 50% Downpayment (Required) and 50% Balance on Check-in. The screenshots were taken before the cleaning fee, conservation fee and tourism tax lines were removed on 30 November 2026, so they still show those three lines.

## 33-guest-book-lower

**Address:** `/client/book#reserve` · **View:** bottom of the booking page

![33-guest-book-lower](screenshots/33-guest-book-lower.jpg)

| # | Type | Label | Goes to / state |
|---|---|---|---|
| 63 | link | Open in Google Maps | Google Maps |
| 64 | link | Open in Google Maps (map card) | Google Maps |
| 65 | link | Get directions | Google Maps directions |
| 66 | link | Instagram | the resort's Instagram page |
| 67 | link | Facebook | the resort's Facebook page |
| 68 | link | TikTok | the resort's TikTok page |
| 69 | link | 50% Downpayment Policy & Rules | `/policy` |
| 70 | link | Cancellation & Rebooking | `/policy#cancellation` |
| 71 | link | Resort House Guidelines | `/policy#house-rules` |
| 72 | link | Privacy & Terms | `/policy#privacy` |

## 34-guest-book-room-and-dates-chosen

**Address:** `/client/book#reserve` · **State:** Room 2 picked and 5 to 7 December chosen, nothing reserved

![34-guest-book-room-and-dates-chosen](screenshots/34-guest-book-room-and-dates-chosen.jpg)

With a room and dates picked, the summary card shows the nightly price, the check-in and check-out dates, the guest count, the price lines, the total and the 50% downpayment. The Choose a room first button (76 on this screenshot) now reads **Reserve**. The calendar shows the picked days as IN and OUT, and days already booked for that room as Booked.

## 35-guest-book-reservation-form

**Address:** `/client/book#reserve` · **State:** the Reserve button was pressed, which opens this window. Nothing is saved until the guest presses Review reservation and then confirms. Numbers label only the window.

![35-guest-book-reservation-form](screenshots/35-guest-book-reservation-form.jpg)

| # | Type | Label | Goes to / state |
|---|---|---|---|
| 1 | button | Close (x) |  |
| 2 | form | Your Bolinao reservation |  |
| 3 | link | Resort Policy | `/policy` |
| 4 | field | Primary Guest Full Name | filled in from the account |
| 5 | field | Email for Digital Voucher | filled in from the account |
| 6 | field | Philippine Mobile (SMS PIN alert) | 11 digits starting with 09 |
| 7 | dropdown | How you'll pay at the resort (GCash, Maya, Credit or debit card, plus any saved methods) | the chosen value is invisible on the live site (white text on a white box); fixed in the code |
| 8 | field | Special requests (optional) |  |
| 9 | button | Review reservation | opens the review screen; the guest still has to confirm |

The window also shows the room, dates, guests, the total, the 50% downpayment and the remaining balance, the monthly limit line ("You can reserve up to 2 rooms on this booking. Bookings left this month: 3.") and "You won't be charged yet". The screenshot still shows the cleaning and conservation fee line that was removed on 30 November 2026.

## 36-guest-account-menu

**Address:** any guest page · **State:** the account button in the header is pressed (the menu closes again without signing out). The name and email at the top of the menu are blurred.

![36-guest-account-menu](screenshots/36-guest-account-menu.jpg)

| # | Type | Label | Goes to / state |
|---|---|---|---|
| 1 | link | My stays | `/client` |
| 2 | link | Profile & payments | `/client/profile` |
| 3 | link | Help & support | `/client/help` |
| 4 | link | Resort website | `/` |
| 5 | button | Sign out | ends the guest session |

## 37-guest-legacy-portal

**Address:** `/client/legacy` · **View:** desktop 1440 px wide. This is the previous resident portal, kept for reviews and refund requests. It has its own header and design. Names are blurred.

![37-guest-legacy-portal](screenshots/37-guest-legacy-portal.jpg)

| # | Type | Label | Goes to / state |
|---|---|---|---|
| 1 | link | Rock View Resident Portal (logo) | `/client` |
| 2 | link | Guest Pass & Hub | `/client` |
| 3 | link | My Bookings & Keycodes | `/client/bookings` |
| 4 | link | Guest Manifest Profile | `/client/profile` |
| 5 | link | Concierge & Orders | `/client/requests` |
| 6 | button | Request Assistance / Dispute | opens a window |
| 7 | link | Book Stay | `/rooms` |
| 8 | button | Sign Out | ends the guest session |
| 9 | button | ASK ROCK VIEW BOT |  |
| 10 | tab | My Profile & Security |  |
| 11 | tab | What to Expect |  |
| 12 | tab | Digital Keycode Pass |  |
| 13 | tab | In-Room Services & Tours |  |
| 14 | tab | Order Tracker (0) |  |
| 15 | form | Guest Profile Details form |  |
| 16 | field | First name (letters only) | filled in |
| 17 | field | Middle name (letters only) | placeholder "Dela" |
| 18 | field | Last name (letters only) | filled in |
| 19 | field | Phone (11 digits) | placeholder 09XXXXXXXXX |
| 20 | field | Emergency contact | placeholder 09XXXXXXXXX |
| 21 | field | City / province (letters only) | placeholder "e.g. Manila" |
| 22 | field | Home / street address | placeholder "Street, Barangay, Subdivision" |
| 23 | button | UPDATE PROFILE DETAILS |  |
| 24 | form | Account Security form |  |
| 25 | field | Account password (minimum 6 characters) | placeholder "Enter new password..." |
| 26 | button | SET ACCOUNT PASSWORD | disabled until a password is typed |
| 27 | button | Open chat (Rock View Bot) |  |

The four stat cards at the top show Stays booked, Total in-room orders, Active pending orders and Total spent.

## 38-guest-legacy-dispute-window

**Address:** `/client/legacy` · **State:** Request Assistance / Dispute is pressed (closed again without sending). Numbers label only the window.

![38-guest-legacy-dispute-window](screenshots/38-guest-legacy-dispute-window.jpg)

| # | Type | Label | Goes to / state |
|---|---|---|---|
| 1 | button | Close (x) |  |
| 2 | form | Submit Issue for Recovery form |  |
| 3 | field | Reservation ID (UUID, if applicable) | the placeholder shows an example UUID |
| 4 | dropdown | Issue category | starts on "Reservation Date / Room Modification" |
| 5 | field | Description of issue |  |
| 6 | button | CANCEL |  |
| 7 | button | SUBMIT TO RECOVERY TEAM | sends the issue to the recovery team |

The intro sentence and the CANCEL label are pale on a light background and hard to read.

## 39-guest-legacy-bookings

**Address:** `/client/legacy/bookings` · **View:** desktop 1440 px wide. Same legacy header as the page above (numbers 1 to 8). This account has no reservations, so the list is empty.

![39-guest-legacy-bookings](screenshots/39-guest-legacy-bookings.jpg)

| # | Type | Label | Goes to / state |
|---|---|---|---|
| 9 | button | Account button (shows the guest name, blurred) |  |
| 10 | link | + BOOK ANOTHER ROOM | `/rooms` |
| 11 | button | EDIT MANIFEST PROFILE | opens the profile editor |
| 12 | link | BROWSE ROOMS | `/rooms` |
| 13 | button | Open chat (Rock View Bot) |  |

The strip above the list shows the guest's verified contact line (email and mobile, email blurred), the emergency contact and the location.

## 40-mobile-guest-my-stays

**Address:** `/client` · **View:** phone, 390 px wide (shown at about 80% size)

![40-mobile-guest-my-stays](screenshots/40-mobile-guest-my-stays.jpg)

On a phone the header keeps only the logo and the account button. The four main links move to a bar fixed to the bottom of the screen.

| # | Type | Label | Goes to / state |
|---|---|---|---|
| 1 | link | Rock View Beach Resort home | `/` |
| 2 | button | Account button (initials) | opens the account menu |
| 3 | tab | Upcoming |  |
| 4 | tab | Completed |  |
| 5 | tab | Cancelled |  |
| 6 | tab | All stays | off screen to the right; the row scrolls sideways |
| 7 | link | Book a room | `/#reserve` |
| 8 | link | Get directions | Google Maps |
| 9 | link | Call the resort | `tel:` front desk |
| 10 | link | Profile & payment methods | `/client/profile` |
| 11 | link | Help & support | `/client/help` |
| 12 | link | Front desk (phone) | `tel:` front desk |
| 13 | link | Resort website | `/` |
| 14 | link | My stays (bottom bar) | `/client` |
| 15 | link | Book (bottom bar) | `/client/book#reserve` |
| 16 | link | Profile (bottom bar) | `/client/profile` |
| 17 | link | Help (bottom bar) | `/client/help` |
| 18 | button | Open 24/7 Resort Concierge Chat | floats over the content above the bottom bar |

## 41-mobile-guest-profile

**Address:** `/client/profile` · **View:** phone, 390 px wide, top of page (the page is 3,463 px tall)

![41-mobile-guest-profile](screenshots/41-mobile-guest-profile.jpg)

The section list becomes a row of chips that scrolls sideways. The edit forms and the payment window have the same fields as on the desktop page (screenshots 23 to 28). Numbers 1, 2 and 30 to 34 are the header, bottom bar and chat button from the page above.

| # | Type | Label | Goes to / state |
|---|---|---|---|
| 3 to 8 | link | Section chips: Personal info, Home address, Emergency contact, Payment methods, Preferences, Sign-in & security | `#gp-...` anchors |
| 9 to 12 | link | Profile progress: Add name and mobile number, Add home address, Add emergency contact, Add payment method | same anchors |
| 13 | button | Edit (Personal info) |  |
| 14 to 16 | button | Add (Home address, Emergency contact, Payment methods) |  |
| 17 | button | Add GCash, Maya, or a card |  |
| 18 to 20 | checkbox | Booking updates by SMS, Booking updates by email, Offers and seasonal rates |  |
| 21 | field | Special requests |  |
| 22 | button | Save requests | disabled |
| 23 | form | Sign-in & security form |  |
| 24 | field | New password |  |
| 25 | field | Confirm new password |  |
| 26 | button | Sign out of this device |  |
| 27 | button | Update password | disabled |
| 28 | link | Front desk (phone) | `tel:` front desk |
| 29 | link | Resort website | `/` |
