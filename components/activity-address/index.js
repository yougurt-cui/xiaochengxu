Component({
  properties: {
    address: Object, disabled: Boolean, pickup: Boolean, field: String, error: String,
    types: { type: Array, value: [{ id: 'pet_shop', name: '宠物店' }, { id: 'pet_hospital', name: '宠物医院' }] },
  },
  methods: {
    choose(e) { this.triggerEvent('change', { store_type: e.currentTarget.dataset.id }); },
    edit(e) {
      const field = e.currentTarget.dataset.field;
      const value = e.detail.value;
      const patch = field === 'region'
        ? { province: value[0], city: value[1], district: value[2] || '' }
        : { [field]: value };
      this.triggerEvent('change', patch);
    },
    reveal(field) {
      const query = this.createSelectorQuery();
      query.select('#' + field).boundingClientRect();
      query.selectViewport().scrollOffset();
      query.exec(([rect, viewport]) => {
        if (rect && viewport) wx.pageScrollTo({ scrollTop: Math.max(0, viewport.scrollTop + rect.top - 80), duration: 180 });
      });
    },
  },
});
