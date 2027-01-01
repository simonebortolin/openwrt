# SPDX-License-Identifier: GPL-2.0-only
#
# Per-board image definitions for the `taroko-sfp` subtarget: single-port
# non-WiFi GPON ONUs on the RLX/Lexra "Taroko" core.  Split from taroko.mk
# so the kernel is built WITHOUT PCI/WiFi/flow-offload and fits the smaller
# kernel partitions (2240 KiB on RTL9601D).

define Device/cig_g-97cp-common
  DEVICE_VENDOR := CIG
  DEVICE_MODEL := G-97CP
  DEVICE_ALT0_VENDOR := ZTE
  DEVICE_ALT0_MODEL := F6005
  DEVICE_ALT1_VENDOR := Nokia
  DEVICE_ALT1_MODEL := G-010G-T
  DEVICE_DTS := rtl9601d_cig-g97cp
  DEVICE_DTS_DIR := $(DTS_DIR)/realtek-luna
  SOC := rtl9601d
  # CIG dual-bank on 16 MiB SPI-NOR: Image A (0x200000–0x900000, 7 MiB), Image B preserved.
  #   k0 = 0x2c0000 (2816k) at 0x200000, r0 = 0x420000 (4224k) at 0x4c0000, the 128k crashlog at 0x8e0000.
  # The CIG bootloader (CIG_bu.en_V3.09.15) mounts a cramfs named "UCIG" at the
  # active image offset and bootm's /uImage from it.  cig-cramfs-kernel wraps the
  # compressed kernel so k0 carries a valid cramfs the bootloader can read.
  # It always copies that uImage to 0x80400000 and unpacks to 0x80000000: our
  # kernels (9.4 MB, 14.5 MB with initramfs) would overwrite their own source,
  # so both carry the lzma-loader (see Build/loader-kernel).  The RAM route
  # (tftpboot 0x80400000 or 0x81000000 + bootm) runs the same loader.
  KERNEL_INITRAMFS := kernel-bin | append-dtb | lzma | loader-kernel | uImage none
  KERNEL := kernel-bin | append-dtb | lzma | loader-kernel | uImage none | cig-cramfs-kernel
  KERNEL_SIZE := $(call flash_kernel_size,2816k)
  IMAGE_SIZE := 4224k
  IMAGES := kernel.bin rootfs.bin sysupgrade.bin
  IMAGE/kernel.bin := append-kernel | check-size $$(KERNEL_SIZE)
  IMAGE/rootfs.bin := append-rootfs | check-size
  IMAGE/sysupgrade.bin := append-rootfs | pad-rootfs | check-size | sysupgrade-tar rootfs=$$$$@ | append-metadata
  # Stock ZTE web UI factory image: initramfs kernel inside a big-endian cramfs
  # named "UCIG". The whole cramfs must fit the 7 MiB Image A bank (7340032 B).
  ARTIFACTS := factory.bin
  ARTIFACT/factory.bin := cig-cramfs-factory | check-size 7340032 | cig-bootm-limit
  # No WiFi; the 2.5GBase-T PHY (RTL8226B-VB) needs luna_eth.c's HiSGMII path.
  # gpon-provision: its SN, MAC and identity live in the config partition.
  # The factory kernel has to stay under 4 MiB (see Build/cig-bootm-limit):
  # no CA bundle (~120 KB compressed) and no ujail/seccomp (~40 KB).  Those
  # are left out subtarget-wide now (../Makefile, config/Config-*.in), so
  # they are not named here: see the note on tplink_xz005-g6.
  DEVICE_PACKAGES := gpon-provision
  # The board names the units ran before this image (zte,f6005 and
  # nokia,g-010g-t) stay accepted, so they sysupgrade without -F.
  SUPPORTED_DEVICES := cig,g-97cp zte,f6005 nokia,g-010g-t
endef

# One image for the three names of the CIG G-97CP board (ZTE F6005 with
# an M02099 BOSA, Nokia G-010G-T with a GN25L95): their device trees differ
# in nothing but the board name.  Two images: about 21 MB of RAM is left
# for Linux, and the RAM (initramfs) boot has to hold the archive and its
# unpacked files at once.
define Device/cig_g-97cp
  $(Device/cig_g-97cp-common)
endef
TARGET_DEVICES += cig_g-97cp

# LuCI over plain HTTP (99-onu-http-only), the same set as the X111W minus
# WiFi and routing extras: it is a single-jack SFU.
define Device/cig_g-97cp-luci
  $(Device/cig_g-97cp-common)
  DEVICE_VARIANT := LuCI
  DEVICE_PACKAGES += luci-app-gpon luci-base luci-mod-admin-full \
	luci-theme-footstrap uhttpd uhttpd-mod-ubus rpcd rpcd-mod-file
endef
TARGET_DEVICES += cig_g-97cp-luci

# Nokia G-010G-R (CIG G-97CL): the G-010G-T's board and firmware with the
# LAN on the RTL9601D's own Gigabit PHY, so its own device tree (no SerDes).
# EXPERIMENTAL: never booted.
define Device/nokia_g-010g-r-common
  $(Device/cig_g-97cp-common)
  DEVICE_VENDOR := Nokia
  DEVICE_MODEL := G-010G-R
  DEVICE_ALT0_VENDOR := CIG
  DEVICE_ALT0_MODEL := G-97CL
  DEVICE_ALT1_VENDOR :=
  DEVICE_ALT1_MODEL :=
  DEVICE_DTS := rtl9601d_nokia-g-010g-r
  SUPPORTED_DEVICES := nokia,g-010g-r cig,g-97cl
endef

define Device/nokia_g-010g-r
  $(Device/nokia_g-010g-r-common)
endef
TARGET_DEVICES += nokia_g-010g-r

define Device/nokia_g-010g-r-luci
  $(Device/nokia_g-010g-r-common)
  DEVICE_VARIANT := LuCI
  DEVICE_PACKAGES += luci-app-gpon luci-base luci-mod-admin-full \
	luci-theme-footstrap uhttpd uhttpd-mod-ubus rpcd rpcd-mod-file
endef
TARGET_DEVICES += nokia_g-010g-r-luci

# RTL9601CI SFP stick on the CIG dual-bank flash: the G-97CP's k0/r0 layout,
# cramfs k0 and images.  EXPERIMENTAL: its SoC side comes from the AFM0003,
# which has never run on hardware either.
define Device/cig_g-97s-common
  $(Device/cig_g-97cp-common)
  DEVICE_MODEL := G-97S
  DEVICE_ALT0_VENDOR := CIG
  DEVICE_ALT0_MODEL := G-97SP
  DEVICE_ALT1_VENDOR := Nokia
  DEVICE_ALT1_MODEL := G-010S-Q
  DEVICE_ALT2_VENDOR := D-Link
  DEVICE_ALT2_MODEL := DPN-100
  DEVICE_ALT2_VARIANT := rev C1
  DEVICE_DTS := rtl9601ci_cig-g97s
  SOC := rtl9601ci
  SUPPORTED_DEVICES := cig,g-97s nokia,g-010s-q dlink,dpn-100-c1
endef

define Device/cig_g-97s
  $(Device/cig_g-97s-common)
endef
TARGET_DEVICES += cig_g-97s

define Device/cig_g-97s-luci
  $(Device/cig_g-97s-common)
  DEVICE_VARIANT := LuCI
  DEVICE_PACKAGES += luci-app-gpon luci-base luci-mod-admin-full \
	luci-theme-footstrap uhttpd uhttpd-mod-ubus rpcd rpcd-mod-file
endef
TARGET_DEVICES += cig_g-97s-luci

define Device/hsgq_x100dg
  DEVICE_VENDOR := HSGQ
  DEVICE_MODEL := X100DG
  DEVICE_DTS := rtl9601d_x100dg
  DEVICE_DTS_DIR := $(DTS_DIR)/realtek-luna
  SOC := rtl9601d
  # 32 MB of RAM cannot unpack a 10 MB initramfs: the dev loop boots the squashfs pair from RAM
  # through phram. The same pair is its flash image: one bank over both of the vendor's 8 MiB,
  #   k0 = 0x2c0000 (2816k) at 0x80000, r0 = 0x4a0000 (4736k) at 0x340000, the 128k crashlog at 0x7e0000.
  KERNEL_SIZE := $(call flash_kernel_size,2816k)
  IMAGE_SIZE := 4736k
  IMAGES := kernel.bin rootfs.bin sysupgrade.bin
  IMAGE/kernel.bin := append-kernel | check-size $$(KERNEL_SIZE)
  IMAGE/rootfs.bin := append-rootfs | check-size
  IMAGE/sysupgrade.bin := append-rootfs | pad-rootfs | check-size | sysupgrade-tar rootfs=$$$$@ | append-metadata
  # gpon-provision: its SN, MAC and RTL8290B laser cal come from its own config partition.
  DEVICE_PACKAGES := gpon-provision
endef
TARGET_DEVICES += hsgq_x100dg

# ODI DFP-34X-2C3 SFP stick: the X100DG's 8 MiB layout and boot loader
# contract, board facts from ReefOS.  EXPERIMENTAL: never booted.
define Device/odi_dfp-34x-2c3
  DEVICE_VENDOR := ODI
  DEVICE_MODEL := DFP-34X-2C3
  DEVICE_ALT0_VENDOR := ODI
  DEVICE_ALT0_MODEL := DFP-34X-2C2
  DEVICE_DTS := rtl9601d_odi-dfp-34x-2c3
  DEVICE_DTS_DIR := $(DTS_DIR)/realtek-luna
  SOC := rtl9601d
  KERNEL_SIZE := $(call flash_kernel_size,2816k)
  IMAGE_SIZE := 4736k
  IMAGES := kernel.bin rootfs.bin sysupgrade.bin
  IMAGE/kernel.bin := append-kernel | check-size $$(KERNEL_SIZE)
  IMAGE/rootfs.bin := append-rootfs | check-size
  IMAGE/sysupgrade.bin := append-rootfs | pad-rootfs | check-size | sysupgrade-tar rootfs=$$$$@ | append-metadata
  DEVICE_PACKAGES := gpon-provision
endef
TARGET_DEVICES += odi_dfp-34x-2c3

define Device/ubnt_uf-instant
  DEVICE_VENDOR := Ubiquiti
  DEVICE_MODEL := UFiber Instant
  DEVICE_ALT0_VENDOR := Ubiquiti
  DEVICE_ALT0_MODEL := UF-Instant
  DEVICE_DTS := rtl9601ci_uf-instant
  DEVICE_DTS_DIR := $(DTS_DIR)/realtek-luna
  SOC := rtl9601ci
  # EXPERIMENTAL, never booted: written from a stock flash dump only.
  # 16 MiB SPI-NOR, the stock dual-bank layout; OpenWrt takes bank 0 as it is,
  #   k0 = 0x300000 (3072k) at 0x80000, r0 = 0x4b0000 (4800k) at 0x380000,
  # bank 1 keeps the stock firmware.
  KERNEL_SIZE := $(call flash_kernel_size,3072k)
  IMAGE_SIZE := 4800k
  IMAGES := kernel.bin rootfs.bin sysupgrade.bin
  IMAGE/kernel.bin := append-kernel | check-size $$(KERNEL_SIZE)
  IMAGE/rootfs.bin := append-rootfs | check-size
  IMAGE/sysupgrade.bin := append-rootfs | pad-rootfs | check-size | sysupgrade-tar rootfs=$$$$@ | append-metadata
  # gpon-provision: the RTL8290B calibration is europa.data in "hw", a layout not
  # decoded yet: the laser stays off until it is.
  DEVICE_PACKAGES := gpon-provision
endef
TARGET_DEVICES += ubnt_uf-instant

define Device/ubnt_wave-fiber-onu
  DEVICE_VENDOR := Ubiquiti
  DEVICE_MODEL := Wave Fiber ONU
  DEVICE_ALT0_VENDOR := Ubiquiti
  DEVICE_ALT0_MODEL := UF-Wave-ONU
  DEVICE_DTS := rtl9601d_ubnt-wave-fiber-onu
  DEVICE_DTS_DIR := $(DTS_DIR)/realtek-luna
  SOC := rtl9601d
  # EXPERIMENTAL, never booted with this target: the board tree comes from
  # micallan17/open-wave-fiber-onu-fw, which runs on it.
  # 16 MiB SPI-NOR, the stock dual-bank layout; the stock 2M k0 is too small,
  # so bank 0 (0x080000-0x7b0000) is split again, U-Boot boots k0 in place:
  #   k0 = 0x300000 (3072k) at 0x80000, r0 = 0x430000 (4288k) at 0x380000,
  # bank 1 keeps the stock firmware.
  KERNEL_SIZE := $(call flash_kernel_size,3072k)
  IMAGE_SIZE := 4288k
  IMAGES := kernel.bin rootfs.bin sysupgrade.bin
  IMAGE/kernel.bin := append-kernel | check-size $$(KERNEL_SIZE)
  IMAGE/rootfs.bin := append-rootfs | check-size
  IMAGE/sysupgrade.bin := append-rootfs | pad-rootfs | check-size | sysupgrade-tar rootfs=$$$$@ | append-metadata
  # RTL8290C BOSA: no driver here yet, the laser is held off (see the tree).
  DEVICE_PACKAGES := gpon-provision
endef
TARGET_DEVICES += ubnt_wave-fiber-onu

define Device/tplink_xz005-g6
  DEVICE_VENDOR := TP-Link
  DEVICE_MODEL := XZ005-G6
  DEVICE_DTS := rtl9601d_xz005g6
  DEVICE_DTS_DIR := $(DTS_DIR)/realtek-luna
  SOC := rtl9601d
  # 4 MiB SPI-NOR, single bank, 4K erase sectors.  The stock 1 MiB k0 cannot
  # hold the ~2.05 MiB kernel, so OpenWrt moves the k0/r0 boundary inside the
  # same span (0x078000-0x3E0000, 3488k), boot/env/config/misc untouched:
  #   k0 = 0x210000 (2112k) at 0x078000, r0 = 0x158000 (1376k) at 0x288000.
  # U-Boot needs no change for it: its bootm runs the uImage in place from
  # flash (0x94078000) and takes the length from the uImage header.
  # TP-Link U-Boot bootm reads the uImage magic at offset +0x200; the 512-byte
  # rtk-uimage-pad ensures `loady 0x80000000 && bootm 0x80000000` works.
  KERNEL_INITRAMFS := kernel-bin | append-dtb | lzma | uImage lzma | rtk-uimage-pad
  KERNEL := kernel-bin | append-dtb | lzma | uImage lzma | rtk-uimage-pad
  KERNEL_SIZE := $(call flash_kernel_size,2112k)
  IMAGE_SIZE := 1376k
  IMAGES := kernel.bin rootfs.bin sysupgrade.bin
  IMAGE/kernel.bin := append-kernel | check-size $$(KERNEL_SIZE)
  IMAGE/rootfs.bin := append-rootfs | check-size
  IMAGE/sysupgrade.bin := append-rootfs | pad-rootfs | check-size | sysupgrade-tar rootfs=$$$$@ | append-metadata
  # No WiFi.  Box ONT with 2.5GBaseT (RTL8221B PHY on HSGMII).
  # gpon-provision: its SN, MAC and identity live in the config partition.
  # Every KiB of r0 left is the settings overlay, so no on-device package
  # manager (apk and the mbedtls it alone pulls in, ~0.9 MiB unpacked) and
  # no HTTP(S) fetcher: this board is upgraded with whole images only.
  # The libraries are named too: every installed package is in
  # /etc/apk/world, so removing a package leaves its libraries behind.
  # NAME ONLY PACKAGES THAT ARE INSTALLED.  All the "-pkg" entries become ONE
  # `apk del` (include/image.mk target-dir-%), make ignores its exit status,
  # and apk refuses the whole list on a single unknown name: build #65 asked
  # for "-iw" after iw had left the subtarget defaults, removed nothing, and
  # the oversized rootfs was dropped without an error.
  DEVICE_PACKAGES := gpon-provision -apk-mbedtls -uclient-fetch \
	-libustream-mbedtls -libmbedtls -libuclient
endef
TARGET_DEVICES += tplink_xz005-g6

define Device/technicolor_afm0003
  DEVICE_VENDOR := Technicolor
  DEVICE_MODEL := AFM0003
  DEVICE_DTS := rtl9601ci_afm0003
  DEVICE_DTS_DIR := $(DTS_DIR)/realtek-luna
  SOC := rtl9601ci
  # 128 MiB SPI-NAND, dual-bank (stock layout from /proc/mtd):
  #   k0 = 0x800000 (8192k) at 0x1900000, r0 = 0x2a40000 (43264k) at 0x2100000.
  # NAND support (CONFIG_LUNA_SPI_NAND) is not yet validated on this SoC family;
  # bring-up is TFTP + bootm (initramfs in RAM, no flash write).
  KERNEL_SIZE := $(call flash_kernel_size,8192k)
  IMAGE_SIZE := 43264k
  IMAGES := kernel.bin rootfs.bin sysupgrade.bin
  IMAGE/kernel.bin := append-kernel | check-size $$(KERNEL_SIZE)
  IMAGE/rootfs.bin := append-rootfs | pad-rootfs | check-size
  IMAGE/sysupgrade.bin := append-rootfs | pad-rootfs | check-size | sysupgrade-tar rootfs=$$$$@ | append-metadata
  # No WiFi.  SFP-module form factor (HSGMII SerDes uplink).
  # Also sold as LEOX LXT-010S-H and HiSense LTE3415-SH+ (same hardware).
  DEVICE_PACKAGES := gpon-provision
endef
TARGET_DEVICES += technicolor_afm0003

define Device/genexis_ft-g2110c-2.5g
  DEVICE_VENDOR := Genexis
  DEVICE_MODEL := FiberTwist FT-G2110C-2.5G
  DEVICE_DTS := rtl9601d_genexis-ft-g2110c-2.5g
  DEVICE_DTS_DIR := $(DTS_DIR)/realtek-luna
  SOC := rtl9601d
  # EXPERIMENTAL, never booted: written from the stock firmwares only.
  # 128 MiB NAND, dual-bank, the AFM0003's layout (k0 = 8192k, r0 = 43264k);
  # NAND is not validated on this SoC family, so bring-up is TFTP + bootm
  # from RAM, no flash write, as on the AFM0003.
  KERNEL_SIZE := $(call flash_kernel_size,8192k)
  IMAGE_SIZE := 43264k
  IMAGES := kernel.bin rootfs.bin sysupgrade.bin
  IMAGE/kernel.bin := append-kernel | check-size $$(KERNEL_SIZE)
  IMAGE/rootfs.bin := append-rootfs | pad-rootfs | check-size
  IMAGE/sysupgrade.bin := append-rootfs | pad-rootfs | check-size | sysupgrade-tar rootfs=$$$$@ | append-metadata
  # No WiFi.  Box ONT with 2.5GBaseT (RTL8221B PHY on HSGMII).
  DEVICE_PACKAGES := gpon-provision
endef
TARGET_DEVICES += genexis_ft-g2110c-2.5g
