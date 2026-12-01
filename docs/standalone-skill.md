# Standalone Leerness skill

Use an existing project's Leerness records for a handoff or review brief in Claude Code or Codex. The host supplies file access, Git and its usual model authentication. Skill use needs no Node, npm, Leerness CLI, configuration file or background service.

## Install in a project

Use a checkout or extracted source bundle of the desired revision. From that bundle run the command for each host you use. The setup helper uses Python 3.8+. It can read simple neighboring skill names with the standard library and uses PyYAML for complex YAML if available. If it cannot determine a name, it stops before installing. Replace PROJECT with an existing project directory.

```sh
python scripts/standalone-skill.py install claude PROJECT
python scripts/standalone-skill.py install codex PROJECT
```

| Host | Project file | Explicit invocation in a new session |
| --- | --- | --- |
| Claude Code | `.claude/skills/leerness/SKILL.md` | `/leerness Prepare a review handoff for T-123` |
| Codex | `.agents/skills/leerness/SKILL.md` | Select the project skill with `$leerness` and ask for the handoff |

The installer operates on one project's selected host directory. It checks for conflicting project skills and the Claude command of the same name. The legacy CLI skill at the Claude path is a collision. Keep it if the project uses its CLI commands. If a personal, plugin or organization skill shares the name, check the origin in the host's skill picker before selecting the project copy.

For a project without Python, copy the prebuilt folder from the same host path in the bundle to a **new** `leerness` directory under that project's host skills directory. Check existing skills and the Claude command first. Cancel on a collision or any copy dialog offering to merge or overwrite. Only the one `SKILL.md` file is required at runtime.

## Verify, update and roll back

Use `python scripts/standalone-skill.py verify HOST PROJECT` from the installed revision to check the entire installed file against the canonical source. It also checks for extra local files. Each generated header records the generator format and the canonical source's SHA-256. In the source checkout, run `verify claude .` and `verify codex .` with the same script to check both generated copies.

To update, close sessions using the skill. Verify the current installation with its original bundle. If it differs, inspect and preserve the local changes first. Move the entire current `leerness` skill directory to a new, unused backup location outside the host's skills directory. Run `install` and `verify` from the new revision, then open a fresh host session. Keep the previous bundle and moved directory until acceptance.

To roll back, verify the new version, move its directory to a separate unused location, and return the saved directory to the vacant original path. Verify with the previous bundle and reopen the host. If installation was interrupted, inspect and move any partial directory aside before restoring. This process changes only the chosen skill directory.

## Regenerate the two distributions

`python scripts/standalone-skill.py render` emits the distribution bytes from `skills/leerness/SKILL.md`. Use binary output when regenerating checked-in files on Windows. Run the focused checks from the repository root with `python scripts/standalone-skill-test.py`. For host discovery details see [Claude Code skills](https://code.claude.com/docs/en/skills) and [Codex skills](https://developers.openai.com/codex/skills/).
