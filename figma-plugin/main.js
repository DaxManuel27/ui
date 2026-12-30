figma.showUI(__html__, { width: 300, height: 170, themeColors: true });
figma.ui.onmessage = async job => {
  try {
    const result = await buildInFigma(figma, job.payload);
    const nodes = await Promise.all(result.screens.map(s => figma.getNodeByIdAsync(s.id)));
    figma.viewport.scrollAndZoomIntoView(nodes);
    figma.ui.postMessage({ id: job.id, result });
  } catch (e) {
    figma.ui.postMessage({ id: job.id, error: String((e && e.message) || e) });
  }
};
