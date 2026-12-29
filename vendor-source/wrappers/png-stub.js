// PNG encoding is outside the Sortownik adapter's API; raw RGBA is used.
export default {PNG:{sync:{write(){throw new Error('PNG encoding not supported');}}}};
