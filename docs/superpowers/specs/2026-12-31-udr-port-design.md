# Porting OpenWrt per UniFi Dream Router (UDR)

Stato: bozza, in attesa di approvazione. Nessun codice scritto.

I dati vengono dall'analisi statica del firmware `UDR.mt7622.v6.1.14`.
**[D]** = letto dal firmware; **[I]** = dedotto, da confermare sull'hardware.

## Scopo

Usare OpenWrt sull'UDR al posto di UniFi OS, con una strada di ritorno al
firmware originale. Il motivo non è stato indicato: si assume un router
domestico di uso generale, con codice proponibile a monte.

**Obiettivi**

1. Avvio da RAM via TFTP, senza scritture sull'eMMC.
2. Installazione su eMMC con `sysupgrade` e configurazione persistente.
3. Ethernet (4 LAN + 1 WAN), Wi-Fi 2.4 e 5 GHz, SD, tasto reset, ventola.
4. Ritorno al firmware originale verificato prima di dichiarare supportata
   l'installazione.

**Fuori dalla prima versione:** PoE, LED, display, Bluetooth, applicazioni
UniFi.

**Da evitare:** sostituire o cancellare preloader, ATF, U-Boot, `Factory`,
`EEPROM` o la partizione `recovery`; pubblicare dati del singolo dispositivo.

## Hardware

| Parte | Dettagli | Fonte |
|---|---|---|
| SoC | MT7622, 2x Cortex-A53 | D |
| RAM | Il DTS dichiara 1008 MiB; dimensione reale da leggere con `free` | I |
| Wi-Fi | MT7622 integrato + MT7915 su PCIe0 (PCIe1 disabilitato) | D |
| Switch | Nodo `mt753x`, porte 5 e 6 SGMII: MT7531. Reset GPIO 54, IRQ 53, `llllw` (porta 4 = WAN) | D, chip I |
| eMMC | `mmc0`, 8 bit, HS200 1.8 V | D |
| SD | `mmc1`, 4 bit, card detect GPIO 52 | D |
| SATA | Controller attivo; il firmware prevede un disco interno | D |
| Reset | GPIO 0, attivo basso | D |
| Console | UART0, 115200; posizione sulla scheda ignota | D |
| I2C0 | LM63 `0x4c`, RTC S35390A `0x30`, LED `0x38` o `0x40`, PoE BCM59121 `0x20` (reset GPIO 68, IRQ 70) | D |
| Display | ST7735 su SPI1, DC GPIO 77, reset GPIO 85 | D |
| UART3 | Attiva, probabilmente Bluetooth dell'MT7915 | I |

### NOR (8 MiB) [D]

| Offset | Dimensione | Nome |
|---|---|---|
| `0x000000` | `0x040000` | Preloader |
| `0x040000` | `0x020000` | ATF |
| `0x060000` | `0x160000` | u-boot |
| `0x1c0000` | `0x010000` | u-boot-env |
| `0x1d0000` | `0x010000` | u-boot-env-2 |
| `0x1e0000` | `0x040000` | Factory |
| `0x220000` | `0x010000` | EEPROM |
| `0x230000` | `0x5d0000` | config |

### eMMC, GPT, settori da 512 byte [D]

| N. | Nome | Inizio | Fine | Contenuto originale |
|---|---|---|---|---|
| 1 | kernel | 2048 | 133119 | ext4 con `uImage` |
| 2 | recovery | 133120 | 198655 | FIT grezzo |
| 3 | root | 198656 | 4392959 | ext4 |
| 4 | log | 4392960 | 6490111 | ext4 |
| 5 | persistent | 6490112 | 10684415 | ext4 |
| 6 | overlay | 10684416 | fine | ext4 |

Questa è la tabella creata dal firmware 6.1.14. I dispositivi prodotti prima
possono avere una tabella diversa: va confrontata prima di ogni scrittura.

## Avvio

U-Boot carica `uImage` dalla partizione 1, poi una copia `.bkp`, poi la
partizione recovery [D]. Il suo device tree contiene tre chiavi con
`required = "image"`, quindi rifiuta le immagini non firmate [D].

Sono presenti `fdt addr`, `fdt rm`, `fdtcontroladdr` e le variabili
d'ambiente modificabili [D]. Il metodo già usato su altri UniFi dovrebbe
quindi valere anche qui [I]:

```
fdt addr $fdtcontroladdr; fdt rm /signature; bootm $loadaddr
```

La modifica riguarda solo la RAM e si perde al riavvio.

Se il caricamento fallisce, `bootcmd` deve proseguire con
`run emmcdualfitrecovery`. Questo non copre un kernel che parte e poi si
blocca: serve il tasto reset, che secondo le stringhe di U-Boot imposta
l'avvio in recovery [I, da provare con il firmware originale].

## Approcci

**A. U-Boot originale, chiavi rimosse in RAM. Consigliato.**
Non tocca il bootloader e conserva la recovery. Dipende dalla prova del
comando qui sopra.

**B. U-Boot di OpenWrt nella NOR**, come le varianti `ubootmod` di UniFi 6 LR.
Avvio più pulito, ma un errore richiede un programmatore SPI, e la recovery
originale andrebbe riadattata. Resta una possibilità futura.

**C. OpenWrt in chroot o container su UniFi OS.** Nessun rischio, ma restano
kernel 4.4 e driver originali: non è un porting.

## Implementazione

Base: `main` di OpenWrt (kernel 6.18), non il codice del 2023 di questo fork
(kernel 5.15).

- **DTS** `mt7622-ubnt-unifi-dream-router.dts`, con `mt7622-ubnt-unifi-6-lr*`
  come riferimento per NOR e Wi-Fi, e BPI-R64 per MT7531 ed eMMC.
- **Calibrazione:** su UniFi 6 LR è in `Factory` a `0x0` (MT7622) e `0x20000`
  (MT7915), con i MAC in `EEPROM` a `0x0` e `0x6`. Punto di partenza, da
  verificare localmente sul backup.
- **Immagini:** FIT initramfs per TFTP e archivio `sysupgrade` con kernel e
  rootfs separati, per il meccanismo eMMC già presente in OpenWrt.
- **eMMC:** kernel grezzo nella partizione 1, squashfs e overlay nella 3. GPT
  invariata; partizioni 2, 4, 5 e 6 non toccate.
- **Base-files:** rete (`lan1`-`lan4`, `wan`), MAC, `platform.sh`, `fw_env`.
- **Pacchetti:** `kmod-mt7915-firmware`, `kmod-hwmon-lm63`,
  `kmod-rtc-s35390a`, supporto eMMC/F2FS.
- **Ventola:** non deve restare ferma. Fino alla verifica del controllo
  automatico dell'LM63, va impostata una velocità fissa prudente.

## Fasi e condizioni per proseguire

| Fase | Attività | Si prosegue se |
|---|---|---|
| 0 | Dati via SSH, backup NOR ed eMMC, prova della recovery originale | Backup leggibile, recovery raggiungibile |
| 1 | DTS e immagine initramfs | La build riesce e la FIT è valida |
| 2 | Apertura, UART, avvio TFTP | Il kernel parte senza scritture su eMMC |
| 3 | Switch, Wi-Fi, SD, ventola, temperature | Tutto funziona da RAM |
| 4 | Installazione eMMC, `sysupgrade`, ritorno all'originale | Andata e ritorno riusciti |
| 5 | LED, PoE, display, un progetto alla volta | Decisione separata |

La fase 1 non richiede il router e può iniziare subito. La fase 2 richiede un
adattatore USB-seriale a 3.3 V, con il livello di tensione misurato prima di
collegarlo.

## Domande aperte

1. Il comando di rimozione delle chiavi funziona sull'U-Boot installato?
2. Il SoC ha il secure boot nei fusibili? Con l'approccio A non dovrebbe
   incidere, con il B sì.
3. Formato e ridondanza dell'ambiente U-Boot. Nel firmware originale non c'è
   `fw_setenv`, quindi la prima modifica avverrà da seriale.
4. Quale microcontrollore LED è montato?
5. La recovery ripristina le partizioni 1 e 3 dopo che OpenWrt le ha
   sovrascritte?
6. Esiste un driver BCM59121 riutilizzabile per il PoE? In OpenWrt `main` non
   è stato trovato.
