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

- [ ] **1. Device tree** `target/linux/mediatek/dts/mt7622-ubnt-unifi-dream-router.dts`.
  Verifica: compila; GPIO, partizioni e bus coincidono con il DTB originale.
- [ ] **2. Profilo** in `image/mt7622.mk`, `sysupgrade` in `platform.sh`
  (partizioni GPT `kernel` e `root`).
  Verifica: `make defconfig` seleziona il dispositivo.
- [ ] **3. Build** di initramfs e sysupgrade con il toolchain ufficiale.
  Verifica: `dumpimage -l` mostra `udr@1`, arm64, gzip; la FIT non si
  sovrappone all'indirizzo di caricamento del kernel.

## Rischi da provare sull'hardware

- Rimozione delle chiavi in U-Boot.
- Offset di calibrazione e MAC, presi da UniFi 6 LR.
- Polarità del card detect SD.
- Velocità della ventola senza il driver originale.
