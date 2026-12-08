# Security Policy

## Reporting a vulnerability

Please don't open a public issue for a security problem. Email
[team@payonify.com](mailto:team@payonify.com) with "Security" in the subject, a description of
the issue and the steps to reproduce it. We'll reply within two working days and keep you
updated until it's fixed.

## Supported versions

Security fixes go into the latest release. Upgrade to it to receive them.

## Keeping your keys safe

- Use this library only on your server. Your secret key must never reach a browser or app.
- Read your keys from environment variables or a secrets manager, not from your code.
- If a key is exposed, roll it in the dashboard under **Developers > API keys**.
- Limit your live keys to your servers' IP addresses under **Security > Allowed IPs**.
