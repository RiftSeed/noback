# Security

Noback is a check that a change must not be able to get around. A way around it is a security problem, and the most useful report this project can receive.

## What to report

- A change that makes a ratchet worse, or weakens the judge, and still passes `noback check --base <ref>` without a record that is valid under the approval mode of the base.
- A record that covers something it was not written for.
- Text from the repository that forges a line of the output, an annotation or the step summary.
- Anything that makes the tool run code, touch the network or write outside the repository when it should not.

What is listed under "What Noback cannot guarantee" in the [README](README.md) is known and is not a vulnerability. A better way to close one of those limits is welcome as an ordinary issue.

## How to report

In private, through GitHub: on the repository page, **Security**, then **Report a vulnerability**. Include the version (`noback --version`), the commands that reproduce it and what you expected. If that button is not there, open an issue that says only that you have a report to make, with no detail, and a private channel is opened for it.

Please do not open a public issue for a way around the check before it is fixed.

## What happens next

A report is answered within seven days. A confirmed way around the check is fixed in a new release, gets a numbered requirement in [SPEC.md](SPEC.md) with a test that names it, and is listed in [ATTACKS.md](ATTACKS.md) with credit to whoever found it, unless they prefer otherwise.

Only the latest release is supported.
