# UDR fase 1: device tree e immagini

**Obiettivo:** immagini OpenWrt per UDR compilate, con una FIT initramfs
avviabile via TFTP dall'U-Boot originale.

**Spec:** `docs/superpowers/specs/2026-12-31-udr-port-design.md`

## Vincoli

- Board: `ubnt,unifi-dream-router`. Configurazione FIT: `udr@1`, il nome che
  U-Boot cerca in `fitbootconf`.
- Compressione gzip, la stessa del kernel originale.
- `Factory`, `EEPROM` e bootloader in sola lettura.
- Nessun dato del singolo dispositivo nel repository.

## Attività

- [x] **1. Device tree** `target/linux/mediatek/dts/mt7622-ubnt-unifi-dream-router.dts`.
  Verifica: compila; GPIO, partizioni e bus coincidono con il DTB originale.
- [x] **2. Profilo** in `image/mt7622.mk`, `sysupgrade` in `platform.sh`
  (partizioni GPT `kernel` e `root`).
  Verifica: `make defconfig` seleziona il dispositivo.
- [x] **3. Build** di initramfs e sysupgrade con il toolchain ufficiale.
  Verifica: `dumpimage -l` mostra `udr@1`, arm64, gzip; la FIT non si
  sovrappone all'indirizzo di caricamento del kernel.

## Rischi da provare sull'hardware

- Rimozione delle chiavi in U-Boot.
- Offset di calibrazione e MAC, presi da UniFi 6 LR.
- Polarità del card detect SD.
- Velocità della ventola senza il driver originale.

## Risultato

Build completata su `main` `1af454c3f`, kernel 6.18.71. Non ancora avviata su
hardware.

| Immagine | Dimensione |
|---|---|
| `initramfs-kernel.bin` | 11,3 MB |
| `squashfs-sysupgrade.bin` | 11,7 MB, da non usare prima della fase 4 |

La FIT caricata a `0x4007FF28` termina a circa `0x40B47000`, sotto
l'indirizzo del kernel `0x44000000`.

Configurazione minima per ripetere la build:

```
CONFIG_TARGET_mediatek=y
CONFIG_TARGET_mediatek_mt7622=y
CONFIG_TARGET_mediatek_mt7622_DEVICE_ubnt_unifi-dream-router=y
CONFIG_TARGET_ROOTFS_INITRAMFS=y
```
