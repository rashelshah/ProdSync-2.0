const KNOWN_AAGUIDS: Record<string, string> = {
  'fbfc3007-154e-4ecc-8c0b-6e020557d7bd': 'Apple iCloud Keychain',
  'ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4': 'Google Password Manager',
  '08987058-cadc-4b81-b6e1-30de50dcbe96': 'Windows Hello',
  '6028b017-b1d4-4c02-b4b3-afcdafc96bb2': 'Windows Hello',
  '9ddd1817-af5a-4672-a2b9-3e3dd95000a9': 'Windows Hello',
  'bada5566-a7aa-401f-bd96-45619a55120d': '1Password Passkey',
  'd548826e-79b4-db40-a3d8-11116f7e8349': 'Bitwarden Passkey',
  '531126d6-e717-415c-9320-3d9aa6981239': 'Dashlane Passkey',
  'adce0002-35bc-c60a-648b-0b25f1f05503': 'MacBook Touch ID',
}

interface AutoNameOptions {
  aaguid?: string | null
  userAgent?: string
  transports?: string[]
}

export function getPasskeyDeviceName({
  aaguid,
  userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  transports = [],
}: AutoNameOptions = {}): string {
  const normalizedAaguid = aaguid?.toLowerCase().trim()

  if (
    normalizedAaguid &&
    normalizedAaguid !== '00000000-0000-0000-0000-000000000000' &&
    KNOWN_AAGUIDS[normalizedAaguid]
  ) {
    const known = KNOWN_AAGUIDS[normalizedAaguid]
    if (known === 'Apple iCloud Keychain') {
      if (/iPhone/i.test(userAgent)) return 'iPhone Face ID (iCloud)'
      if (/iPad/i.test(userAgent)) return 'iPad Touch/Face ID (iCloud)'
      if (/Macintosh|Mac OS X/i.test(userAgent)) return 'MacBook Touch ID (iCloud)'
    }
    if (known === 'Google Password Manager' && /Android/i.test(userAgent)) {
      return 'Android Fingerprint'
    }
    return known
  }

  const isCrossPlatform =
    transports.length > 0 &&
    !transports.includes('internal') &&
    (transports.includes('usb') || transports.includes('nfc') || transports.includes('ble'))

  if (isCrossPlatform) {
    return 'Security Key'
  }

  if (/iPhone/i.test(userAgent)) return 'iPhone Face ID'
  if (/iPad/i.test(userAgent)) return 'iPad Face ID / Touch ID'
  if (/Macintosh|Mac OS X/i.test(userAgent)) return 'MacBook Touch ID'
  if (/Android/i.test(userAgent)) return 'Android Fingerprint'
  if (/Windows/i.test(userAgent)) return 'Windows Hello'
  if (/CrOS/i.test(userAgent)) return 'Chromebook Passkey'
  if (/Linux/i.test(userAgent)) return 'Linux Passkey'

  return 'Linked Passkey'
}
