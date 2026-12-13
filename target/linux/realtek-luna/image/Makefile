# SPDX-License-Identifier: GPL-2.0-only

include $(TOPDIR)/rules.mk
include $(INCLUDE_DIR)/image.mk

# Realtek "Luna" U-Boot expects a legacy uImage: MIPS/Linux/kernel, LZMA
# compressed, load+entry at 0x80000000 (per vendor fwu.sh / on-board uImage).
# Bring-up is run-from-RAM: a uImage carrying an embedded initramfs is
# TFTP'd into RAM and bootm'd; no flash write during bring-up.
KERNEL_LOADADDR:=0x80000000

# lc=2 instead of the OpenWrt default lc=1: doubles the literal-context
# probability models (from 4 to 16 per position), so the compressor predicts
# bytes better without changing the data.  lc+lp must be <= 4 for standard
# LZMA SDK decoders (including the vendor U-Boot on every Luna board);
# lc=2+lp=2 = 4, at the limit.  The decompressor's RAM cost rises from 6 KiB
# to 24 KiB — negligible on a 32-128 MiB board.
define Build/lzma
	$(call Build/lzma-no-dict,-lc2 -lp2 -pb2 $(1))
endef

define Device/Default
  PROFILES := Default
  KERNEL_NAME := vmlinux
  # Legacy vendor U-Boot passes no DT, so append the board DTB to the kernel
  # (CONFIG_MIPS_RAW_APPENDED_DTB); head.S finds it and sets fw_passed_dtb.
  KERNEL_INITRAMFS := kernel-bin | append-dtb | lzma | uImage lzma
  KERNEL := kernel-bin | append-dtb | lzma | uImage lzma
  IMAGE_NAME = $$(IMAGE_PREFIX)-$$(2)
  IMAGES :=
endef

# A RAM-only diagnosis kernel (build-openwrt --variant memory-debug / slab-debug / perf) is
# never flashed, so it is held to no partition: the TFTP boot is its only route to a unit.
flash_kernel_size = $(if $(CONFIG_KERNEL_MEM_ALLOC_PROFILING)$(CONFIG_KERNEL_SLUB_DEBUG)$(CONFIG_KERNEL_PERF_EVENTS),,$(1))

# CIG bootloader cramfs factory image: wraps the initramfs uImage inside a
# big-endian cramfs named "UCIG" (the stock CIG firmware container format).
# The CIG U-Boot validates a CRC-32/BZIP2 (poly 0x04C11DB7) stored as the
# last 4 bytes (big-endian) of the image; without it the web UI rejects the
# file.  The stock `supgrade` FTP-upgrade command also mounts the cramfs and
# reads /etc/hwInfo.cfg before writing; a stub file satisfies the check.
# Algorithm from hack-gpon/hack-gpon-private cig_f6005_unlock/crc.c.
#
# Before bootm, its fsload also shows /etc/sys.info and the SWVER line of
# /etc/sys.cfg ("Warning: Load /etc Failed!" when they are missing): stubs.
define cig-cramfs-etc
	printf '%s\n' '229 1 1' '229 2 1' '229 17 1' '229 18 1' \
		'229 33 1' '229 34 1' '229 36 1' '229 49 1' '229 50 1' > $(1)/hwInfo.cfg
	printf '%s\n' 'PRODUCT Type = sfu' 'SS  Type     = noss' 'DSP Type     = nodsp' \
		'WIFI Type    = nowifi' 'XDSL Type    = nodsl' > $(1)/sys.info
	printf '%s\n' 'CUSTOMER=OpenWrt' 'SWVER=OpenWrt' > $(1)/sys.cfg
endef

# The CIG fsload always puts /uImage at 0x80400000 and its bootm unpacks it
# to 0x80000000: with over 4 MiB of data the copy runs over the uImage
# header, bootm refuses it (overlap) and starts its "check Backup File
# System" recovery instead.  No factory image for a kernel that cannot boot.
define Build/cig-bootm-limit
	@[ ! -f $@ ] || [ $$(stat -c%s $(KDIR)/tmp/$(KERNEL_INITRAMFS_IMAGE)) -le $$((4194304 + 64)) ] || { \
		$(call ERROR_MESSAGE,    WARNING: $(KERNEL_INITRAMFS_IMAGE) has over 4 MiB of data: the CIG bootm cannot start it$(comma) no $(notdir $@)); \
		rm -f $@; \
	}
endef

define Build/cig-cramfs-factory
	rm -rf $@.cramfs-root
	mkdir -p $@.cramfs-root/bootimg $@.cramfs-root/etc
	cp $(KDIR)/tmp/$(KERNEL_INITRAMFS_IMAGE) $@.cramfs-root/uImage
	$(call cig-cramfs-etc,$@.cramfs-root/etc)
	mkfs.cramfs -N big -n UCIG $@.cramfs-root $@
	rm -rf $@.cramfs-root
	printf '%s\n' \
		'import sys, struct' \
		'd = open(sys.argv[1], "rb").read()' \
		'c = 0xFFFFFFFF' \
		'for b in d:' \
		'    c ^= b << 24' \
		'    for _ in range(8):' \
		'        c = ((c << 1) ^ 0x04C11DB7 if c & 0x80000000 else c << 1) & 0xFFFFFFFF' \
		'open(sys.argv[1], "ab").write(struct.pack(">I", c ^ 0xFFFFFFFF))' \
		| python3 - $@
endef

# CIG cramfs kernel wrapper: wraps the pipeline's kernel ($@) inside a
# big-endian cramfs so the CIG bootloader can extract /uImage from the k0
# partition at boot.  Used in the KERNEL pipeline for devices whose
# bootloader reads cramfs, not bare uImage (ZTE F6005).  The CRC-32/BZIP2
# trailer is included so the bootloader's integrity check passes.
define Build/cig-cramfs-kernel
	mv $@ $@.uImage
	rm -rf $@.cramfs-root
	mkdir -p $@.cramfs-root/etc
	mv $@.uImage $@.cramfs-root/uImage
	$(call cig-cramfs-etc,$@.cramfs-root/etc)
	mkfs.cramfs -N big -n UCIG $@.cramfs-root $@
	rm -rf $@.cramfs-root
	printf '%s\n' \
		'import sys, struct' \
		'd = open(sys.argv[1], "rb").read()' \
		'c = 0xFFFFFFFF' \
		'for b in d:' \
		'    c ^= b << 24' \
		'    for _ in range(8):' \
		'        c = ((c << 1) ^ 0x04C11DB7 if c & 0x80000000 else c << 1) & 0xFFFFFFFF' \
		'open(sys.argv[1], "ab").write(struct.pack(">I", c ^ 0xFFFFFFFF))' \
		| python3 - $@
endef

# Realtek Luna U-Boot on some TP-Link boards (e.g. XZ005-G6) has a patched
# bootm that reads the uImage magic at offset +0x200 instead of +0x0.  The
# stock kernel partition carries a 512-byte proprietary header before the
# standard uImage; for OpenWrt images we just prepend 512 zero bytes so that
# bootm finds the magic at the expected offset.
# lzma-loader wrapper for boot loaders that unpack an LZMA uImage in place
# with too little room.  The CIG boot loader (ZTE F6005) always copies the
# uImage to 0x80400000 and unpacks it to 0x80000000, so any kernel over
# 4 MiB uncompressed overwrites its own source ("LZMA: uncompress or
# overwrite error").  With `loader-kernel | uImage none` bootm only copies the
# loader to 0x80000000.  The loader moves itself to LUNA_LOADER_ADDR (above
# the initramfs kernel, 15.2 MB with its BSS before LuCI and ~2 MB more with
# it, and below U-Boot, whose boot_params sit at 0x81ADDF10), unpacks the
# kernel to 0x80000000 and jumps to it with the boot loader's a0..a3 untouched.
LUNA_LOADER_ADDR := 0x81400000

define Build/loader-kernel
	rm -rf $@.src
	$(MAKE) -C lzma-loader \
		PKG_BUILD_DIR="$@.src" \
		TARGET_DIR="$(dir $@)" LOADER_NAME="$(notdir $@)" \
		LZMA_TEXT_START=$(LUNA_LOADER_ADDR) \
		LOADADDR=$(KERNEL_LOADADDR) \
		LOADER_DATA="$@" \
		SUBTARGET=$(SUBTARGET) \
		compile loader.bin
	mv "$@.bin" "$@"
	rm -rf $@.src
endef

define Build/rtk-uimage-pad
	dd if=/dev/zero bs=512 count=1 2>/dev/null | cat - $@ > $@.new
	mv $@.new $@
endef

include $(SUBTARGET).mk

$(eval $(call BuildImage))
