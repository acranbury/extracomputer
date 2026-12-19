# GitHub issue tracker

Issues and specs live in GitHub Issues for `acranbury/extracomputer`. Use the `gh` CLI from the repo root. Before the first write in a session, confirm that `gh repo view --json nameWithOwner --jq .nameWithOwner` returns `acranbury/extracomputer`. If needed, pass `--repo acranbury/extracomputer` explicitly to issue commands.

## Conventions

- **Publish an issue or spec** with `gh issue create --title "..." --body-file <file>`.
- **Fetch an issue** with `gh issue view <number> --json number,title,body,labels,comments`.
- **List issues** with `gh issue list --state open --json number,title,body,labels,comments`. Filter by label or state as needed.
- **Comment** with `gh issue comment <number> --body-file <file>`.
- **Change labels** with `gh issue edit <number> --add-label "<label>"` or `--remove-label "<label>"`.
- **Close an issue** after posting the reason as a comment with `gh issue close <number>`.

## Issue relationships

Use GitHub sub-issues and issue dependencies. Look up an issue's numeric database ID with `gh api repos/acranbury/extracomputer/issues/<number> --jq .id`.

- **Attach a child issue** with `gh api --method POST repos/acranbury/extracomputer/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>`. If sub-issues are unavailable, add `Part of #<parent>` to the child body.
- **Set a blocker** with `gh api --method POST repos/acranbury/extracomputer/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`. If dependencies are unavailable, add `Blocked by: #<number>` to the child body for each blocker.
- **Count open blockers** with `gh api repos/acranbury/extracomputer/issues/<number> --jq .issue_dependencies_summary.blocked_by`. An issue is unblocked when every blocker is closed. For blockers recorded in the issue body, check the linked issues directly.

## Pull requests as a triage surface

**PRs as a request surface: no.**

If enabled later, apply the same triage labels and states to external PRs. Use `gh pr list` to find PRs and `gh pr view`, `gh pr diff`, `gh pr comment`, `gh pr edit`, or `gh pr close` as needed.

## Wayfinding

- Create the map as a GitHub issue labelled `wayfinder:map`. Keep notes, decisions, and open questions in its body.
- Add tickets as sub-issues with one of `wayfinder:research`, `wayfinder:prototype`, `wayfinder:grilling`, or `wayfinder:task`. If sub-issues are unavailable, track children in the map's task list.
- Use `gh api --paginate repos/acranbury/extracomputer/issues/<map>/sub_issues` to read the child issues in map order. Pick the first open, unassigned ticket with no open blockers.
- Claim a ticket with `gh issue edit <number> --add-assignee @me`. To resolve it, post the answer in a comment, close the ticket, and add a link under the map's `## Decisions so far` heading.
