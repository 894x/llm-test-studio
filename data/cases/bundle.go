// Package casebundle exposes the immutable case catalog shipped with llm-test-studio.
package casebundle

import "embed"

// Bundle contains the built-in Case definitions, retired Case documents and
// the auxiliary load template. Catalog readers discover selectable Cases by layout.
//
//go:embed */*/*.json */*.json compatibility/*/*/*.json
var Bundle embed.FS
