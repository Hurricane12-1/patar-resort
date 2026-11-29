# Sign-up, sign-in code and password reset: limits and checks

Scope: every route that creates an account or sends a code by email or text.

| Route | What it does |
|---|---|
| `POST /api/auth/forgot-password` | Emails a 6-digit reset code (and texts the phone on the account) |
| `POST /api/auth/reset-password` | Checks the code and sets the new password |
| `POST /api/auth/register` | Creates a guest account straight away |
| `POST /api/auth/signup/initiate` | Starts a sign-up and sends the confirmation code |
| `POST /api/auth/signup/resend-2fa` | Sends a new confirmation code |
| `POST /api/auth/signup/expire-unconfirmed` | Cancels a pending sign-up and sends a "try again" notice |
| `POST /api/auth/otp/send` | Sends a sign-in code to any address |
| `POST /api/auth/otp/verify` | Checks a sign-in, sign-up or reset code and signs the guest in |
| `POST /api/auth/check-duplicate` | Tells the sign-up form whether an email or phone is taken |

## Automated tests

```
cd server
npm run test:security
```

54 of the tests cover this area: the limits (with a fake clock), the reset request and the final reset step, the account lookup, and real HTTP requests against the routes with an in-memory stand-in for the database. Nothing is emailed or texted.

## What changed and why

- **`/auth/register` can no longer take over an account.** It used to reuse the id of any guest record with the same email, replace that guest's password with the new one, and return a sign-in token for them. Anyone who knew a guest's email could sign in as that guest. It now answers 409 when the address already has a guest, staff or sign-in account, and it checks all of them.
- **The reset reply is the same for every address.** It used to say which addresses had an account, and whether a phone number was on file (with its first and last digits). Now every address gets "If that email has an account, a 6-digit code is on its way."
- **Only an address with an account is emailed.** Before, the server mailed a reset code to any address typed in, which let anyone send mail from the resort's address to strangers.
- **A guest can't be flooded with texts.** One phone number gets at most 3 texts an hour from sign-up and reset. When the cap is reached the email still goes out and the text is skipped.
- **Wrong sign-in codes are counted per address.** After 5 wrong codes for an address the code is retired, and guesses are refused until a new code is requested or 15 minutes pass. That caps guessing at about 20 tries per 15 minutes for each address, however many visitors it comes from, out of 900,000 possible codes. Requesting a new code is itself limited (below).
- **The final reset step counts wrong codes too.** The screens call `/auth/reset-password` directly, and it used to accept any number of guesses. Now 5 wrong codes retire the code, and further guesses for that address from the same visitor are refused for 15 minutes.
- **A reset finds every account.** It looked for the account in the first 50 sign-in users only, so a guest past that could be sent a code and then be told no account exists. It now searches up to 5,000 sign-in users, plus the customers, profiles and staff tables.
- **A reset changes the password everywhere it is kept.** A guest can sign in against the sign-in service, the customers table, or the server's own customer file, and any one match lets them in. The reset used to skip the customer file, so the old password could keep working there. It now changes every place that has a record for the account. If any of them cannot be changed, the reset fails, the code stays valid, and the guest can try again.
- **The "your sign-up expired" email** only goes to an address that really had a pending sign-up.
- **The visitor address can't be faked.** The chat limit and these limits use the address the hosting proxy saw. They used to read the first `X-Forwarded-For` entry, which the sender writes.

## Limits

Counts are kept in memory. They reset when the server restarts, and each server instance counts on its own.

| Kind | One address | Wait between | One visitor |
|---|---|---|---|
| Password reset | 3 per 15 min | 60 s | 10 per hour |
| Sign-up code (start and resend) | 4 per 15 min | 25 s | 15 per hour |
| Sign-in code | 4 per 15 min | 25 s | 15 per hour |
| Create account | 3 per 15 min | none | 8 per hour |
| Sign-up expiry notice | none | none | 20 per hour |
| Email or phone check | none | none | 40 per 10 min |

Rules that apply on top, to every kind that sends mail: 6 messages per address per 15 minutes in total, 25 per visitor per hour in total, and 120 per hour and 400 per day for the whole site (the daily cap keeps the resort's mail account under Gmail's limit). Gmail addresses count once however they are written (dots and `+tags` are ignored).

A refused request answers 429 with a plain message ("Too many requests. Try again in 12 minutes.") and a `Retry-After` header. A refused request uses up none of the allowance. The numbers live in `server/src/lib/authSendGuard.js`.

## Manual checks

Replace `$API` with the staging API URL.

| # | Check | How | Expected |
|---|---|---|---|
| 1 | Reset reply does not reveal accounts | Request a reset for a real address and for `nobody@example.com` | Same status and same body |
| 2 | Reset wait | Request a reset twice for one address within a minute | Second answer is 429 with `Retry-After` |
| 3 | Reset to a stranger | Request a reset for an address with no account | No email arrives |
| 4 | Take over an account | `POST $API/api/auth/register` with an existing guest's email and a new password | 409, and the guest's old password still works |
| 5 | Code guessing | Send 5 wrong codes to `/api/auth/otp/verify` for one address, then the right code | 429 for the right code until the block ends |
| 6 | Text flood | Start 4 sign-ups within an hour with the same phone number and different emails | Only 3 texts arrive |
| 7 | Visitor address | Repeat check 2 with a random `X-Forwarded-For` header each time | Still limited |
| 8 | Reset code guessing | Request a reset, then send 5 wrong codes to `/api/auth/reset-password`, then the right one | The right code is refused (429) |
| 9 | Old password after a reset | Reset a guest's password, then sign in with the old one | Refused |
| 10 | Guest past the 50th account | Reset the password of a guest who signed up after the first 50 accounts | Works |

## Not covered here

- **Supabase's own emails.** The browser can still call Supabase sign-up directly with the public key. In the Supabase dashboard (Authentication) turn off "Allow new users to sign up" if the server creates every account, and keep its email rate limit low.
- **`SUPABASE_JWT_SECRET` on Render.** Without it the server signs guest tokens with a secret that is written in the code. Set it to the project's JWT secret.
- **Audit log address.** The audit log still reads the first `X-Forwarded-For` entry, so the address saved with an audit entry can be forged.
- **Signed-in sessions after a reset.** A reset changes the password but does not end sessions that are already signed in. A guest's token stays valid until it expires (7 days).
