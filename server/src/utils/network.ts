import os from 'os';

const VIRTUAL_NAME_PATTERN = /(virtualbox|vbox|vmware|vethernet|hyper-v|wsl|docker|tailscale|zerotier|hamachi|nordlynx|tun|tap|loopback|bridge)/i;
const WIFI_NAME_PATTERN = /(wi-?fi|wlan|wireless|airport|en0)/i;
const ETHERNET_NAME_PATTERN = /(ethernet|eth\d|en\d)/i;

/**
 * Discovers the real local Wi-Fi / Ethernet IPv4 address for local network transfers,
 * prioritizing active Wi-Fi/LAN adapters and avoiding virtual/host-only adapters.
 */
export function getLocalIpAddress(): string {
  const nets = os.networkInterfaces();
  const candidates: Array<{ address: string; score: number }> = [];

  for (const name of Object.keys(nets)) {
    const netList = nets[name];
    if (!netList) continue;

    for (const net of netList) {
      if (net.family !== 'IPv4' || net.internal) continue;
      const addr = net.address;
      if (addr.startsWith('169.254.')) continue; // Ignore APIPA link-local

      let score = 0;
      if (WIFI_NAME_PATTERN.test(name)) score += 100;
      else if (ETHERNET_NAME_PATTERN.test(name)) score += 50;

      if (VIRTUAL_NAME_PATTERN.test(name)) score -= 200;
      if (addr.startsWith('192.168.56.')) score -= 150; // VirtualBox Host-Only default

      if (addr.startsWith('192.168.')) score += 30;
      else if (addr.startsWith('10.')) score += 20;
      else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(addr)) score += 10;

      candidates.push({ address: addr, score });
    }
  }

  if (candidates.length === 0) return '127.0.0.1';
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].address;
}
