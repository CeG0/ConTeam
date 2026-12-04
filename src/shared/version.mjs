import metadata from '../../package.json' with { type: 'json' }

// npm requires SemVer, while ConTeam displays numeric release revisions as a fourth segment.
const revision = /^(\d+\.\d+\.\d+)\+(\d+)$/.exec(metadata.version)

export const APP_VERSION = revision ? `${revision[1]}.${revision[2]}` : metadata.version
export const BUILD_REVISION = revision?.[2]
