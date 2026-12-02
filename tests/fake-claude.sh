#!/bin/sh
exec node --import tsx "$(dirname "$0")/fake-claude.ts" "$@"
