# SPDX-License-Identifier: GPL-2.0-only

ARCH:=mips
SUBTARGET:=taroko-sfp
BOARD:=realtek-luna
BOARDNAME:=Realtek Luna - RLX Taroko core, single-port non-WiFi (RTL9601B, RTL9601CI, RTL9601D)
CPU_TYPE:=mips32

# Same core errata mitigations as the taroko subtarget — both run on RLX
# "Taroko" and both need the Lexra MDU workaround and the rlx branch fix.
# See taroko/target.mk for the full rationale of each flag.
# -march=mips2: the core runs only parts of MIPS32 (clz and the trap instructions
# are emulated by the kernel), so the packages keep to the MIPS II set it runs.
CFLAGS:=-Os -pipe -mno-branch-likely -march=mips2 -mtune=mips32 -fno-schedule-insns2 -mfix-rlx -mdivide-breaks

define Target/Description
	Build firmware images for single-port Realtek Luna GPON ONUs without WiFi:
	SFP modules (AFM0003 / LXT-010S-H / LTE3415-SH+, ODI DFP-34X-2C3) and
	box ONTs (X100DG, ZTE F6005, Nokia G-010G-R, Genexis FT-G2110C-2.5G, Ubiquiti
	Wave Fiber ONU).  Same RLX "Taroko" core as the taroko subtarget, but the
	kernel is built WITHOUT PCI, WiFi and flow offload, so the compressed
	image fits the 2240 KiB kernel partition on the RTL9601D boards.
endef
