import { test, expect } from '@playwright/test';
import { DemoPage } from './controllers/DemoPage';

// what jsdom cannot see: the layout of the line where a message is written
for(const [screen, viewport] of [['a desktop', { width: 1280, height: 720 }], ['a phone', { width: 390, height: 760 }]] as const){
  test.describe(`the input line on ${screen}`, () => {
    test.use({ viewport });

    test('has small square buttons at the bottom of the text box, and a menu that fits in the window', async ({ page }) => {
      const demo = new DemoPage(page);
      await demo.goto();
      const widget = await demo.readyWidget();

      const box = (await widget.textarea.boundingBox())!;
      for(const button of [widget.moreButton, widget.sendButton]){
        const at = (await button.boundingBox())!;
        expect(at.height).toBeLessThanOrEqual(56);
        expect(Math.abs(at.width - at.height)).toBeLessThanOrEqual(4);
        expect(Math.abs((at.y + at.height) - (box.y + box.height))).toBeLessThanOrEqual(8);
      }

      await widget.moreButton.click();
      await expect(widget.moreMenu).toBeVisible();
      // (the panel slides in: wait for it to stop)
      await expect.poll(async () => (await widget.moreMenu.boundingBox())!.y + (await widget.moreMenu.boundingBox())!.height).toBeLessThanOrEqual(box.y + box.height);
      const panel = (await widget.moreMenu.boundingBox())!;
      const chat = (await widget.root.boundingBox())!;
      expect(panel.x).toBeGreaterThanOrEqual(chat.x);
      expect(panel.y).toBeGreaterThanOrEqual(chat.y);
      expect(panel.x + panel.width).toBeLessThanOrEqual(chat.x + chat.width);
    });
  });
}
