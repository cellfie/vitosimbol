import { describe, expect, it } from "vitest";
import { formatMoneyTyping, parseMoneyInput } from "./input-format";

describe("formato de dinero es-AR", () => {
  it("interpreta lo tipeado como centavos", () => {
    expect(formatMoneyTyping("1")).toBe("0,01");
    expect(formatMoneyTyping("1234")).toBe("12,34");
    expect(formatMoneyTyping("100000")).toBe("1.000,00");
  });

  it("ignora caracteres que no son dígitos y devuelve vacío sin dígitos", () => {
    expect(formatMoneyTyping("abc")).toBe("");
    expect(formatMoneyTyping("")).toBe("");
    expect(formatMoneyTyping("$ 1.000,00")).toBe("1.000,00");
  });

  it("el valor formateado vuelve al número original (fondo inicial)", () => {
    expect(parseMoneyInput(formatMoneyTyping("100000"))).toBe(1000);
    expect(parseMoneyInput("1.234,56")).toBe(1234.56);
    expect(parseMoneyInput("")).toBe(0);
  });
});
