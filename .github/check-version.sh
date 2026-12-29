#!/bin/sh
# Fails unless this checkout is exactly 0.0.1 above the version on the branch given.
set -eu
read_version() { sed -n 's/^ *version: "\([0-9.]*\)".*/\1/p'; }
base=$(git show "$1:package.blood" | read_version)
head=$(read_version < package.blood)
want="${base%.*}.$((${base##*.} + 1))"
if [ "$head" != "$want" ]; then
    echo "package.blood says $head. This pull request should make it $want (base is $base)."
    exit 1
fi
if ! grep -qF "pub const VERSION: str = \"$head\"" pages.blood; then
    echo "VERSION in pages.blood should be $head, like package.blood."
    exit 1
fi
