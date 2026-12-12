/*
 * Arch specific code for Realtek Luna (RLX Taroko) boards
 *
 * The console is the SoC's ns16550a at 0x18002000 with its registers on a
 * 4-byte stride (DTS: reg-shift = <2>, reg-io-width = <1>).  The boot loader
 * has already set the baud rate, so only THR and LSR are touched here.
 *
 * This program is free software; you can redistribute it and/or modify it
 * under the terms of the GNU General Public License version 2 as published
 * by the Free Software Foundation.
 */

#include <stdint.h>
#include <stddef.h>

#define KSEG1			0xa0000000
#define KSEG1ADDR(a)		((((uint32_t)(a)) & 0x1fffffff) | KSEG1)

#define UART_BASE		KSEG1ADDR(0x18002000)
#define UART_THR		(UART_BASE + (0 << 2))
#define UART_LSR		(UART_BASE + (5 << 2))
#define UART_LSR_THRE		0x20

#define READREG(r)		(*(volatile uint8_t *)(r))
#define WRITEREG(r, v)		(*(volatile uint8_t *)(r)) = (v)

void board_init(void)
{
}

void board_putc(int ch)
{
	unsigned int tries = 100000;

	/* bounded: a UART that never drains must not stop the kernel boot */
	while (!(READREG(UART_LSR) & UART_LSR_THRE) && --tries)
		;
	WRITEREG(UART_THR, ch);
}
