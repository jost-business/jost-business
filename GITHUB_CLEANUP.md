# GitHub Cleanup Checklist for PWA Countdown Migration

After the move from GitHub Pages to Docker, clean up the following:

## 1. Disable GitHub Pages

**Link:** https://github.com/jost-business/jost-business/settings/pages

- [ ] Go to Settings → Pages
- [ ] Source: make sure it is set to "None"
- [ ] Verify that no GitHub Pages deployment is active any more

## 2. Clean Up GitHub Secrets

**Link:** https://github.com/jost-business/jost-business/settings/secrets/actions

- [ ] Delete: `GH_TOKEN` (if present)
- [ ] Delete: `GITHUB_TOKEN` (if only used for the PWA)
- [ ] Keep: other secrets that other workflows need

## 3. Check Environments

**Link:** https://github.com/jost-business/jost-business/settings/environments

- [ ] Delete the environment "github-pages" (if present)
- [ ] Delete the environment "pwa-countdown" (if present)
- [ ] Keep: environments of other deployments

## 4. Verify Action Permissions

**Link:** https://github.com/jost-business/jost-business/settings/actions

- [ ] Go to Settings → Actions → General
- [ ] Verify that Actions are still enabled for other workflows

## 5. Clean Up Deploy Keys

**Link:** https://github.com/jost-business/jost-business/settings/keys

- [ ] Delete deploy keys that were only for the PWA

## 6. Delete Workflow Runs (Optional)

**Link:** https://github.com/jost-business/jost-business/actions

- [ ] Go to Actions
- [ ] Delete old "Deploy PWA Countdown" runs (optional, to clean up the archive)

## 7. Check Branch Protection Rules

**Link:** https://github.com/jost-business/jost-business/settings/branch_protection_rules/new

- [ ] Verify that there are no rules specific to the PWA

## Summary

After these steps GitHub should be clean and reflect only the Docker-based deployment.

**Important:** The PWA is now deployed to `countdown.jost.business` through Docker. GitHub Pages is no longer needed! 🚀
