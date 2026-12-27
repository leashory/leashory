# Security

Leashory has not been audited by anyone outside the project. The contracts have no admin and can't be paused or changed.

## Report a problem

Please don't open a public issue for something that could cost people money. Use **Security > Report a vulnerability** on this repository. Only the maintainers can read it.

Tell us what goes wrong, how to repeat it, and which file it is in. A failing test is the best report. Please give us time to look before you publish it: the contracts can't be changed, so the only thing that helps people is telling them to freeze and move their money.

There is no bug bounty at the moment.

## What counts

- An agent that pays more than its leash allows, or someone who is not on the list
- One key alone that takes money out, loosens a leash or takes the vault over
- A signature that is accepted and should not be, or that works twice
- Money that gets stuck in a way the docs don't mention
- A page that shows one thing and has you sign another

Known and accepted risks are in [chain/SECURITY-REVIEW.md](chain/SECURITY-REVIEW.md).
