// Package performanceplans exposes the built-in quick performance plans.
package performanceplans

import "embed"

// Bundle lists current presets at the root. Published IDs under compatibility/
// remain available for direct lookup without appearing in the picker.
//
//go:embed *.json compatibility/*.json
var Bundle embed.FS
