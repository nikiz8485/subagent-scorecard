# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [0.1.1] - 2026-12-14

### Changed
- Plugin manifest declares that the plugin makes no network calls (`network.hosts` is empty).
- Marketplace manifest has a description.

## [0.1.0] - 2026-12-14

### Added
- `list`, `show`, `grade` and `report` commands.
- Reader for Claude Code subagent transcripts, with de-duplication of split API messages.
- Append-only grades file that keeps a snapshot of each graded run.
- Per-category model recommendation based on grades.
- Claude Code plugin with a `grade-subagents` skill.
